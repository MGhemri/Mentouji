-- Frais de livraison à la charge de l'acheteur (décision de Neo), calculés au passage de commande une fois l'adresse connue, par wilaya, avec un
-- tarif « public » et un tarif « business ». Qui fixe les prix : si Mentouji travaille avec une société de livraison, c'est elle (prix par wilaya) ;
-- sinon chaque boutique crée sa propre liste de prix par wilaya. Le choix se fait au back-office (`delivery_config_set`, config.manage, motif, journal).
-- Réglage `delivery_fee_mode` : 0 = frais non appliqués (défaut), 1 = appliqués ; il ne passe à 1 que si au moins un prix existe pour la source retenue.
-- Mode actif : une wilaya sans prix pour l'audience de l'acheteur = non livrée, commande refusée. Le frais est stocké à part (`delivery_fee_cents`),
-- hors total des articles et hors commission. Aucun montant n'est fourni par défaut : ils sont saisis par la société de livraison ou les boutiques.
-- Le barème par zones et poids de la migration 0045 n'est plus utilisé au passage de commande.
insert into public.iam_settings (key, int_value) values ('delivery_fee_mode', 0) on conflict (key) do nothing;
alter table public.orders add column delivery_fee_cents bigint not null default 0 check (delivery_fee_cents >= 0);

create table public.delivery_config (
  singleton boolean primary key default true check (singleton),
  source text not null default 'store' check (source in ('provider', 'store')),
  provider_id uuid references public.logistics_providers (id),
  check (source <> 'provider' or provider_id is not null)
);
insert into public.delivery_config default values;
create table public.delivery_prices (
  owner_kind text not null check (owner_kind in ('provider', 'store')),
  owner_id uuid not null,
  wilaya_code text not null references public.wilayas (code),
  audience text not null check (audience in ('public', 'business')),
  fee_cents bigint not null check (fee_cents >= 0),
  updated_at timestamptz not null default now(),
  primary key (owner_kind, owner_id, wilaya_code, audience)
);
alter table public.delivery_config enable row level security;
alter table public.delivery_prices enable row level security;
create policy delivery_config_select on public.delivery_config for select to authenticated using (true);
create policy delivery_prices_select on public.delivery_prices for select to authenticated using (true);
grant select on public.delivery_config, public.delivery_prices to authenticated;

-- Enregistre d'un coup la liste de prix d'un propriétaire : [{wilaya, audience, fee_cents}] ; fee_cents null = wilaya non livrée.
create or replace function public.delivery_prices_save(p_kind text, p_owner uuid, p_prices jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare e jsonb; n integer := 0; org uuid; w text; a text; f bigint;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if p_kind = 'store' then
    if not iam.can_on_store('store.manage', p_owner) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  elsif p_kind = 'provider' then
    select organization_id into org from public.logistics_providers where id = p_owner;
    if org is null then raise exception 'Prestataire introuvable' using errcode = 'P0002'; end if;
    if not (iam.can_on_org('logistics.operate', org) or iam.can_global('logistics.configure')) then
      raise exception 'Droit logistique requis' using errcode = '42501'; end if;
  else raise exception 'Propriétaire invalide' using errcode = '23514'; end if;
  if jsonb_typeof(p_prices) <> 'array' then raise exception 'Liste de prix invalide' using errcode = '23514'; end if;
  for e in select * from jsonb_array_elements(p_prices) loop
    w := e ->> 'wilaya'; a := e ->> 'audience';
    if a not in ('public', 'business') or not exists (select 1 from public.wilayas where code = w) then
      raise exception 'Wilaya ou audience invalide' using errcode = '23514'; end if;
    if e -> 'fee_cents' is null or jsonb_typeof(e -> 'fee_cents') = 'null' then
      delete from public.delivery_prices where owner_kind = p_kind and owner_id = p_owner and wilaya_code = w and audience = a;
    else
      f := (e ->> 'fee_cents')::bigint;
      insert into public.delivery_prices (owner_kind, owner_id, wilaya_code, audience, fee_cents) values (p_kind, p_owner, w, a, f)
      on conflict (owner_kind, owner_id, wilaya_code, audience) do update set fee_cents = excluded.fee_cents, updated_at = now();
    end if;
    n := n + 1;
  end loop;
  perform iam.audit('delivery.prices_saved', p_kind, p_owner, 'global', null, null, jsonb_build_object('entries', n));
  return n;
end $$;

create or replace function public.delivery_config_set(p_source text, p_provider uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'config.manage requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if p_source = 'provider' and not exists (select 1 from public.logistics_providers where id = p_provider and status = 'active') then
    raise exception 'Prestataire actif requis' using errcode = '23514'; end if;
  update public.delivery_config set source = p_source, provider_id = case when p_source = 'provider' then p_provider end;
  perform iam.audit('delivery.config_set', 'delivery_config', null, 'global', null, p_reason, jsonb_build_object('source', p_source, 'provider', p_provider));
end $$;

create or replace function public.delivery_fee_mode_set(p_on boolean, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.delivery_config;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'config.manage requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  select * into c from public.delivery_config;
  if p_on and not exists (select 1 from public.delivery_prices where owner_kind = c.source and (c.source = 'store' or owner_id = c.provider_id)) then
    raise exception 'Aucun prix de livraison saisi pour la source retenue' using errcode = '23514'; end if;
  update public.iam_settings set int_value = case when p_on then 1 else 0 end where key = 'delivery_fee_mode';
  perform iam.audit('delivery.fee_mode_set', 'setting', null, 'global', null, p_reason, jsonb_build_object('on', p_on));
end $$;

create or replace function iam.cart_delivery_fee(p_buyer uuid, p_store uuid, p_wilaya text)
returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare code text; c public.delivery_config; aud text;
begin
  if coalesce((select int_value from public.iam_settings where key = 'delivery_fee_mode'), 0) <> 1 then return 0; end if;
  select w.code into code from public.wilayas w where w.code = btrim(p_wilaya) or lower(w.name_fr) = lower(btrim(p_wilaya)) limit 1;
  select * into c from public.delivery_config;
  aud := case when iam.buyer_kind() = 'business' then 'business' else 'public' end;
  return (select fee_cents from public.delivery_prices
          where owner_kind = c.source and owner_id = case when c.source = 'provider' then c.provider_id else p_store end
            and wilaya_code = code and audience = aud);
end $$;
revoke all on function iam.cart_delivery_fee(uuid, uuid, text) from public, anon, authenticated;

-- Aperçu avant confirmation : frais par boutique pour l'adresse choisie (null = wilaya non livrée : la commande serait refusée).
create or replace function public.cart_delivery_quote(p_address uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); addr public.buyer_addresses; st record; res jsonb := '[]'::jsonb;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into addr from public.buyer_addresses where id = p_address and user_id = me;
  if addr.id is null then raise exception 'Adresse introuvable' using errcode = 'P0002'; end if;
  for st in select distinct p.store_id from public.cart_items c join public.skus s on s.id = c.sku_id
            join public.products p on p.id = s.product_id where c.buyer_id = me order by 1 loop
    res := res || jsonb_build_object('store_id', st.store_id, 'fee_cents', iam.cart_delivery_fee(me, st.store_id, addr.wilaya));
  end loop;
  return jsonb_build_object('enabled', coalesce((select int_value from public.iam_settings where key = 'delivery_fee_mode'), 0) = 1, 'stores', res);
end $$;
revoke all on function public.delivery_prices_save(text, uuid, jsonb), public.delivery_config_set(text, uuid, text),
  public.delivery_fee_mode_set(boolean, text), public.cart_delivery_quote(uuid) from public, anon;
grant execute on function public.delivery_prices_save(text, uuid, jsonb), public.delivery_config_set(text, uuid, text),
  public.delivery_fee_mode_set(boolean, text), public.cart_delivery_quote(uuid) to authenticated;

create or replace function public.checkout_with_payment(p_address uuid, p_key text, p_method public.payment_method)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); fp text; claim jsonb; addr public.buyer_addresses; st record; it record;
        oid uuid; total bigint; rid uuid; ids uuid[] := '{}'; result jsonb; rule public.config_rule_versions;
        refusals integer; maxref integer; dep integer; ost public.order_status; due timestamptz; hrs integer;
        perish boolean; dep_cents bigint; fee bigint;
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
    fee := iam.cart_delivery_fee(me, st.store_id, addr.wilaya);
    if fee is null then raise exception 'Livraison non tarifée pour cette wilaya et ce poids' using errcode = '23514'; end if;
    total := 0;
    insert into public.orders (buyer_id, store_id, total_cents, address, status, payment_method, payment_due_at, delivery_fee_cents)
    values (me, st.store_id, 1, to_jsonb(addr) - 'user_id' - 'created_at', ost, p_method, due, fee) returning id into oid;
    for it in select c.sku_id, c.quantity, s.code, s.price_cents, s.audience, s.product_id, pr.name_fr
              from public.cart_items c join public.skus s on s.id = c.sku_id join public.products pr on pr.id = s.product_id
              where c.buyer_id = me and pr.store_id = st.store_id order by c.sku_id loop
      if iam.b2b_quantity_error(it.sku_id, it.quantity) is not null then
        raise exception 'Quantité non conforme : %', it.code using errcode = '23514'; end if;
      if not iam.product_public(it.product_id) or not iam.audience_allows(it.audience) then
        raise exception 'Article indisponible : %', it.code using errcode = '23514'; end if;
      rid := public.stock_reserve(it.sku_id, it.quantity);
      perform public.stock_consume(rid);
      insert into public.order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity)
      values (oid, it.sku_id, it.code, it.name_fr, iam.unit_price_cents(it.sku_id, it.quantity), it.quantity);
      total := total + iam.unit_price_cents(it.sku_id, it.quantity) * it.quantity;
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

create or replace function public.checkout_simulated(p_address uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); fp text; claim jsonb; addr public.buyer_addresses; st record; it record;
        oid uuid; total bigint; rid uuid; ids uuid[] := '{}'; result jsonb; fee bigint;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into addr from public.buyer_addresses where id = p_address and user_id = me;
  if addr.id is null then raise exception 'Adresse introuvable' using errcode = 'P0002'; end if;
  -- Empreinte = adresse : la clé identifie l'opération ; le panier est vidé au succès, il ne peut donc pas entrer dans l'empreinte.
  fp := md5(p_address::text);
  claim := public.idem_claim('checkout.simulated', p_key, fp);
  if claim ->> 'state' = 'replay' then return claim -> 'response'; end if;
  if not exists (select 1 from public.cart_items where buyer_id = me) then
    raise exception 'Panier vide' using errcode = '23514'; end if;
  for st in select distinct p.store_id from public.cart_items c join public.skus s on s.id = c.sku_id
            join public.products p on p.id = s.product_id where c.buyer_id = me order by 1 loop
    fee := iam.cart_delivery_fee(me, st.store_id, addr.wilaya);
    if fee is null then raise exception 'Livraison non tarifée pour cette wilaya et ce poids' using errcode = '23514'; end if;
    total := 0;
    insert into public.orders (buyer_id, store_id, total_cents, address, delivery_fee_cents)
    values (me, st.store_id, 1, to_jsonb(addr) - 'user_id' - 'created_at', fee) returning id into oid;
    for it in select c.sku_id, c.quantity, s.code, s.price_cents, s.audience, s.product_id, pr.name_fr
              from public.cart_items c join public.skus s on s.id = c.sku_id join public.products pr on pr.id = s.product_id
              where c.buyer_id = me and pr.store_id = st.store_id order by c.sku_id loop
      if iam.b2b_quantity_error(it.sku_id, it.quantity) is not null then
        raise exception 'Quantité non conforme : %', it.code using errcode = '23514'; end if;
      if not iam.product_public(it.product_id) or not iam.audience_allows(it.audience) then
        raise exception 'Article indisponible : %', it.code using errcode = '23514'; end if;
      rid := public.stock_reserve(it.sku_id, it.quantity);
      perform public.stock_consume(rid);
      insert into public.order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity)
      values (oid, it.sku_id, it.code, it.name_fr, iam.unit_price_cents(it.sku_id, it.quantity), it.quantity);
      total := total + iam.unit_price_cents(it.sku_id, it.quantity) * it.quantity;
    end loop;
    update public.orders set total_cents = total where id = oid;
    insert into public.order_events (order_id, status, actor_id, reason) values (oid, 'paid_simulated', me, 'paiement simulé');
    ids := ids || oid;
  end loop;
  delete from public.cart_items where buyer_id = me;
  result := jsonb_build_object('order_ids', to_jsonb(ids));
  perform public.idem_complete('checkout.simulated', p_key, result);
  return result;
end $$;
