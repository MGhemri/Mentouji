-- Règles de paiement validées par le propriétaire (11/12) : choix du mode par produit (surcharge du choix de la boutique), acompte
-- optionnel, blocage du paiement à la livraison après N refus, preuve de paiement (BaridiMob, virement) validée au back-office avec
-- annulation automatique à délai réglable. Paiement DIRECT au vendeur ; AUCUN encaissement réel : les cartes CIB/Edahabia restent
-- SIMULÉES tant qu'aucune passerelle homologuée n'est autorisée. Valeurs dans la règle versionnée `orders.payment` (rien en dur).
alter type public.order_status add value if not exists 'awaiting_payment';
alter type public.order_status add value if not exists 'refused';
alter table public.orders add column payment_method public.payment_method;
alter table public.orders add column deposit_cents bigint not null default 0 check (deposit_cents >= 0);
alter table public.orders add column payment_due_at timestamptz;

insert into public.permissions (key, description) values
  ('payment.verify', 'Valider ou refuser une preuve de paiement');
insert into public.role_permissions (role, permission) values ('ADMIN', 'payment.verify'), ('COMMERCIAL', 'payment.verify');

-- 1. Surcharge par produit : si un produit a au moins une ligne, elle remplace le choix de la boutique pour ce produit.
create table public.product_payment_methods (
  product_id uuid not null references public.products (id) on delete cascade,
  method public.payment_method not null,
  enabled boolean not null default true,
  primary key (product_id, method)
);
alter table public.product_payment_methods enable row level security;
create policy ppm_select on public.product_payment_methods for select to authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
grant select on public.product_payment_methods to authenticated;

create or replace function public.product_payment_method_set(p_product uuid, p_method public.payment_method, p_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare st uuid;
begin
  select store_id into st from public.products where id = p_product;
  if st is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_store('store.manage', st) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  insert into public.product_payment_methods (product_id, method, enabled) values (p_product, p_method, p_enabled)
    on conflict (product_id, method) do update set enabled = excluded.enabled;
  perform iam.audit('product.payment_method', 'product', p_product, 'organization',
    (select organization_id from public.stores where id = st), null, jsonb_build_object('method', p_method, 'enabled', p_enabled));
end $$;

-- 2. Acompte optionnel par boutique (pourcentage ; null = aucun).
create table public.store_payment_policy (
  store_id uuid primary key references public.stores (id) on delete cascade,
  deposit_percent integer check (deposit_percent between 1 and 99)
);
alter table public.store_payment_policy enable row level security;
create policy spp_select on public.store_payment_policy for select to authenticated
  using (exists (select 1 from public.stores s where s.id = store_id));
grant select on public.store_payment_policy to authenticated;

create or replace function public.store_deposit_set(p_store uuid, p_percent integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_on_store('store.manage', p_store) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_percent is not null and (p_percent < 1 or p_percent > 99) then
    raise exception 'Acompte invalide (1 à 99 %%)' using errcode = '23514'; end if;
  insert into public.store_payment_policy (store_id, deposit_percent) values (p_store, p_percent)
    on conflict (store_id) do update set deposit_percent = excluded.deposit_percent;
  perform iam.audit('store.deposit', 'store', p_store, 'organization',
    (select organization_id from public.stores where id = p_store), null, jsonb_build_object('percent', p_percent));
end $$;

-- Mode autorisé pour un produit : surcharge du produit si elle existe, sinon choix de la boutique.
create or replace function iam.method_allowed(p_product uuid, p_store uuid, p_method public.payment_method)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select case when exists (select 1 from public.product_payment_methods where product_id = p_product)
    then exists (select 1 from public.product_payment_methods where product_id = p_product and method = p_method and enabled)
    else exists (select 1 from public.store_payment_methods where store_id = p_store and method = p_method and enabled) end;
$$;

-- Remise en stock tracée (lot RETOUR), partagée par l'expiration et le refus à la livraison.
create or replace function iam.order_restock(p_order uuid, p_label text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare it record; lid uuid;
begin
  for it in select sku_id, quantity from public.order_items where order_id = p_order order by sku_id loop
    perform 1 from public.skus where id = it.sku_id for update;
    insert into public.stock_lots (sku_id, lot_code, quantity_on_hand) values (it.sku_id, 'RETOUR', 0)
      on conflict (sku_id, lot_code) do nothing;
    select id into lid from public.stock_lots where sku_id = it.sku_id and lot_code = 'RETOUR' for update;
    update public.stock_lots set quantity_on_hand = quantity_on_hand + it.quantity where id = lid;
    insert into public.inventory_movements (lot_id, delta, kind, reason, actor_id)
    values (lid, it.quantity, 'return', p_label || ' ' || p_order, auth.uid());
  end loop;
end $$;

-- 3. Paiement : choix du mode au passage de commande.
create or replace function public.checkout_with_payment(p_address uuid, p_key text, p_method public.payment_method)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); fp text; claim jsonb; addr public.buyer_addresses; st record; it record;
        oid uuid; total bigint; rid uuid; ids uuid[] := '{}'; result jsonb; rule public.config_rule_versions;
        refusals integer; maxref integer; dep integer; ost public.order_status; due timestamptz; hrs integer;
        perish boolean; dep_cents bigint;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into addr from public.buyer_addresses where id = p_address and user_id = me;
  if addr.id is null then raise exception 'Adresse introuvable' using errcode = 'P0002'; end if;
  fp := md5(p_address::text || p_method::text);
  claim := public.idem_claim('checkout.payment', p_key, fp);
  if claim ->> 'state' = 'replay' then return claim -> 'response'; end if;
  if not exists (select 1 from public.cart_items where buyer_id = me) then
    raise exception 'Panier vide' using errcode = '23514'; end if;
  rule := public.config_resolve('orders.payment', now(), '{}'::jsonb);
  for st in select distinct p.store_id from public.cart_items c join public.skus s on s.id = c.sku_id
            join public.products p on p.id = s.product_id where c.buyer_id = me order by 1 loop
    if exists (select 1 from public.cart_items c join public.skus s on s.id = c.sku_id join public.products pr on pr.id = s.product_id
               where c.buyer_id = me and pr.store_id = st.store_id and not iam.method_allowed(pr.id, st.store_id, p_method)) then
      raise exception 'Mode de paiement non proposé par le vendeur pour ces articles' using errcode = '23514'; end if;
    select coalesce(bool_or(pr.perishable), false) into perish from public.cart_items c join public.skus s on s.id = c.sku_id
      join public.products pr on pr.id = s.product_id where c.buyer_id = me and pr.store_id = st.store_id;
    ost := 'paid_simulated'; due := null; dep := null;
    select deposit_percent into dep from public.store_payment_policy where store_id = st.store_id;
    if p_method = 'cod' then
      maxref := (rule.params ->> 'max_cod_refusals')::integer;
      if maxref is not null then
        select count(*) into refusals from public.orders where buyer_id = me and payment_method = 'cod' and status = 'refused';
        if refusals >= maxref then
          raise exception 'Paiement à la livraison indisponible après % refus' , maxref using errcode = '23514'; end if;
      end if;
    end if;
    if p_method in ('baridimob', 'transfer') or (p_method = 'cod' and dep is not null) then
      hrs := case when perish then (rule.params ->> 'proof_hours_perishable')::integer else (rule.params ->> 'proof_hours')::integer end;
      if rule.id is null or hrs is null or hrs < 1 then
        raise exception 'Délais de preuve de paiement non configurés' using errcode = '23514'; end if;
      ost := 'awaiting_payment'; due := now() + make_interval(hours => hrs);
    end if;
    total := 0;
    insert into public.orders (buyer_id, store_id, total_cents, address, status, payment_method, payment_due_at)
    values (me, st.store_id, 1, to_jsonb(addr) - 'user_id' - 'created_at', ost, p_method, due) returning id into oid;
    for it in select c.sku_id, c.quantity, s.code, s.price_cents, s.audience, s.product_id, pr.name_fr
              from public.cart_items c join public.skus s on s.id = c.sku_id join public.products pr on pr.id = s.product_id
              where c.buyer_id = me and pr.store_id = st.store_id order by c.sku_id loop
      if not iam.product_public(it.product_id) or not iam.audience_allows(it.audience) then
        raise exception 'Article indisponible : %', it.code using errcode = '23514'; end if;
      rid := public.stock_reserve(it.sku_id, it.quantity);
      perform public.stock_consume(rid);
      insert into public.order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity)
      values (oid, it.sku_id, it.code, it.name_fr, it.price_cents, it.quantity);
      total := total + it.price_cents * it.quantity;
    end loop;
    dep_cents := case when p_method = 'cod' and dep is not null then (total * dep + 99) / 100 else 0 end;
    update public.orders set total_cents = total, deposit_cents = dep_cents where id = oid;
    insert into public.order_events (order_id, status, actor_id, reason) values (oid, ost, me,
      case when ost = 'awaiting_payment' then 'en attente de la preuve de paiement' else 'paiement simulé (' || p_method || ')' end);
    ids := ids || oid;
  end loop;
  delete from public.cart_items where buyer_id = me;
  result := jsonb_build_object('order_ids', to_jsonb(ids));
  perform public.idem_complete('checkout.payment', p_key, result);
  return result;
end $$;

-- 4. Preuve de paiement : dépôt par l'acheteur, décision au back-office, expiration automatique.
create type public.proof_status as enum ('pending', 'accepted', 'rejected');
create table public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  storage_path text not null check (length(btrim(storage_path)) > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  status public.proof_status not null default 'pending',
  decided_by uuid references public.profiles (id),
  decision_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index payment_proofs_one_pending on public.payment_proofs (order_id) where status = 'pending';
alter table public.payment_proofs enable row level security;
create policy proofs_select on public.payment_proofs for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = auth.uid()) or iam.can_global('payment.verify'));
grant select on public.payment_proofs to authenticated;

create or replace function public.payment_proof_register(p_order uuid, p_path text, p_sha256 text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; pid uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.buyer_id is distinct from auth.uid() then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if o.status <> 'awaiting_payment' then raise exception 'Aucune preuve attendue pour cette commande' using errcode = '23514'; end if;
  if o.payment_due_at is not null and now() > o.payment_due_at then raise exception 'Délai de preuve dépassé' using errcode = '23514'; end if;
  insert into public.payment_proofs (order_id, storage_path, sha256) values (p_order, p_path, p_sha256) returning id into pid;
  perform iam.audit('payment.proof_registered', 'order', p_order, 'global', null, null, '{}'::jsonb);
  return pid;
exception when unique_violation then
  raise exception 'Une preuve est déjà en attente de validation' using errcode = '23514';
end $$;

create or replace function public.payment_proof_decide(p_proof uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.payment_proofs; o public.orders;
begin
  if auth.uid() is null or not iam.can_global('payment.verify') then raise exception 'Permission requise' using errcode = '42501'; end if;
  select * into pr from public.payment_proofs where id = p_proof for update;
  if pr.id is null then raise exception 'Preuve introuvable' using errcode = 'P0002'; end if;
  if pr.status <> 'pending' then raise exception 'Décision déjà prise' using errcode = '23514'; end if;
  if not p_accept and (p_reason is null or length(btrim(p_reason)) = 0) then
    raise exception 'Motif obligatoire pour un refus' using errcode = '23514'; end if;
  select * into o from public.orders where id = pr.order_id for update;
  if o.status <> 'awaiting_payment' then raise exception 'Commande plus en attente de paiement' using errcode = '23514'; end if;
  update public.payment_proofs set status = case when p_accept then 'accepted' else 'rejected' end::public.proof_status,
    decided_by = auth.uid(), decision_reason = p_reason, decided_at = now() where id = p_proof;
  if p_accept then
    update public.orders set status = 'paid_simulated' where id = o.id;
    insert into public.order_events (order_id, status, actor_id, reason) values (o.id, 'paid_simulated', auth.uid(), 'preuve de paiement validée');
  end if;
  perform iam.audit('payment.proof_decided', 'order', o.id, 'global', null, p_reason, jsonb_build_object('accepted', p_accept));
end $$;

-- Annulation automatique des commandes dont la preuve n'est pas arrivée à temps (tâche serveur planifiée, service_role).
create or replace function public.payment_expire_overdue() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; n integer := 0;
begin
  for o in select id, store_id from public.orders where status = 'awaiting_payment' and payment_due_at < now() order by id for update skip locked loop
    perform iam.order_restock(o.id, 'expiration paiement commande');
    update public.orders set status = 'cancelled' where id = o.id;
    insert into public.order_events (order_id, status, actor_id, reason)
    values (o.id, 'cancelled', null, 'preuve de paiement non reçue dans le délai : annulation automatique, stock remis');
    perform iam.audit('order.expired', 'order', o.id, 'organization', (select organization_id from public.stores where id = o.store_id), null, '{}'::jsonb);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 5. Refus à la livraison (paiement à la livraison) : stock remis, compteur de refus de l'acheteur.
create or replace function public.order_refuse_delivery(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_store('store.manage', o.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if o.status <> 'shipped' or o.payment_method is distinct from 'cod' then
    raise exception 'Refus possible seulement pour une commande expédiée à payer à la livraison' using errcode = '23514'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  perform iam.order_restock(p_order, 'refus à la livraison commande');
  update public.orders set status = 'refused' where id = p_order;
  insert into public.order_events (order_id, status, actor_id, reason) values (p_order, 'refused', auth.uid(), p_reason);
  perform iam.audit('order.delivery_refused', 'order', p_order, 'organization',
    (select organization_id from public.stores where id = o.store_id), p_reason, '{}'::jsonb);
end $$;

-- Valeurs par défaut proposées en brouillon (double validation) : 3 refus, preuve sous 48 h (24 h pour le périssable).
create or replace function public.config_propose_payment_defaults() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'Permission requise' using errcode = '42501'; end if;
  if exists (select 1 from public.config_rule_versions where rule_key = 'orders.payment') then return 0; end if;
  perform public.config_create_draft('orders.payment', 'global', null, 0, now(), null,
    '{"max_cod_refusals":3,"proof_hours":48,"proof_hours_perishable":24,"legal_review":"a_valider"}'::jsonb,
    'Valeurs par défaut : 3 refus à la livraison, preuve sous 48 h (24 h pour le périssable)');
  return 1;
end $$;

revoke all on function public.product_payment_method_set(uuid, public.payment_method, boolean), public.store_deposit_set(uuid, integer),
  public.checkout_with_payment(uuid, text, public.payment_method), public.payment_proof_register(uuid, text, text),
  public.payment_proof_decide(uuid, boolean, text), public.payment_expire_overdue(), public.order_refuse_delivery(uuid, text),
  public.config_propose_payment_defaults() from public, anon;
revoke all on function iam.method_allowed(uuid, uuid, public.payment_method), iam.order_restock(uuid, text) from public, anon, authenticated;
grant execute on function public.product_payment_method_set(uuid, public.payment_method, boolean), public.store_deposit_set(uuid, integer),
  public.checkout_with_payment(uuid, text, public.payment_method), public.payment_proof_register(uuid, text, text),
  public.payment_proof_decide(uuid, boolean, text), public.order_refuse_delivery(uuid, text),
  public.config_propose_payment_defaults() to authenticated;
grant execute on function public.payment_expire_overdue() to service_role;
