-- E3.1 : adresses, panier, commande avec paiement SIMULÉ (aucun encaissement réel), suivi.
-- Règle D-V5 : panier mono-boutique tant que le drapeau « cart.multi_store » n'est pas activé par l'administration.
create type public.order_status as enum ('paid_simulated', 'preparing', 'shipped', 'delivered');

create table public.buyer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 60),
  recipient text not null check (length(btrim(recipient)) between 2 and 120),
  line1 text not null check (length(btrim(line1)) between 3 and 200),
  city text not null check (length(btrim(city)) between 1 and 80),
  wilaya text not null check (length(btrim(wilaya)) between 1 and 80),
  created_at timestamptz not null default now()
);
create index buyer_addresses_user_idx on public.buyer_addresses (user_id);

create table public.cart_items (
  buyer_id uuid not null references public.profiles (id) on delete cascade,
  sku_id uuid not null references public.skus (id),
  quantity integer not null check (quantity between 1 and 999),
  updated_at timestamptz not null default now(),
  primary key (buyer_id, sku_id)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles (id),
  store_id uuid not null references public.stores (id),
  status public.order_status not null default 'paid_simulated',
  total_cents bigint not null check (total_cents > 0),
  address jsonb not null,
  payment_mode text not null default 'simulated' check (payment_mode = 'simulated'),
  created_at timestamptz not null default now()
);
create index orders_buyer_idx on public.orders (buyer_id);
create index orders_store_idx on public.orders (store_id);

create table public.order_items (
  order_id uuid not null references public.orders (id) on delete cascade,
  sku_id uuid not null references public.skus (id),
  sku_code text not null,
  product_name text not null,
  unit_price_cents bigint not null check (unit_price_cents > 0),
  quantity integer not null check (quantity > 0),
  primary key (order_id, sku_id)
);

create table public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  status public.order_status not null,
  actor_id uuid references public.profiles (id),
  reason text,
  created_at timestamptz not null default now()
);
create trigger order_events_immutable before update or delete on public.order_events
  for each row execute function iam.forbid_change();

alter table public.buyer_addresses enable row level security;
alter table public.cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;

create policy addresses_own on public.buyer_addresses for select to authenticated using (user_id = auth.uid());
create policy cart_own on public.cart_items for select to authenticated using (buyer_id = auth.uid());
create policy orders_select on public.orders for select to authenticated
  using (buyer_id = auth.uid() or iam.can_on_store('store.read', store_id));
create policy order_items_select on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_items.order_id
                 and (o.buyer_id = auth.uid() or iam.can_on_store('store.read', o.store_id))));
create policy order_events_select on public.order_events for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_events.order_id
                 and (o.buyer_id = auth.uid() or iam.can_on_store('store.read', o.store_id))));
grant select on public.buyer_addresses, public.cart_items, public.orders, public.order_items, public.order_events to authenticated;

create or replace function public.address_upsert(p_label text, p_recipient text, p_line1 text, p_city text, p_wilaya text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare aid uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if (select count(*) from public.buyer_addresses where user_id = auth.uid()) >= 20 then
    raise exception 'Nombre maximal d''adresses atteint' using errcode = '23514'; end if;
  insert into public.buyer_addresses (user_id, label, recipient, line1, city, wilaya)
  values (auth.uid(), p_label, p_recipient, p_line1, p_city, p_wilaya) returning id into aid;
  return aid;
end $$;

create or replace function public.cart_set_item(p_sku uuid, p_quantity integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); k public.skus; st uuid;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 999 then raise exception 'Quantité invalide' using errcode = '23514'; end if;
  if p_quantity = 0 then delete from public.cart_items where buyer_id = me and sku_id = p_sku; return; end if;
  select * into k from public.skus where id = p_sku;
  if k.id is null or not iam.product_public(k.product_id) or not iam.audience_allows(k.audience) then
    raise exception 'Article indisponible' using errcode = 'P0002'; end if;
  select store_id into st from public.products where id = k.product_id;
  if not public.feature_enabled('cart.multi_store') and exists (
       select 1 from public.cart_items c join public.skus s on s.id = c.sku_id join public.products p on p.id = s.product_id
       where c.buyer_id = me and c.sku_id <> p_sku and p.store_id <> st) then
    raise exception 'Panier mono-boutique : videz le panier ou terminez la commande en cours' using errcode = '23514'; end if;
  insert into public.cart_items (buyer_id, sku_id, quantity) values (me, p_sku, p_quantity)
  on conflict (buyer_id, sku_id) do update set quantity = excluded.quantity, updated_at = now();
end $$;

-- Validation du panier : réservation puis consommation du stock dans UNE transaction, une commande par boutique,
-- paiement simulé. Idempotent par clé : un rejeu renvoie les mêmes commandes sans nouvelle consommation.
create or replace function public.checkout_simulated(p_address uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); fp text; claim jsonb; addr public.buyer_addresses; st record; it record;
        oid uuid; total bigint; rid uuid; ids uuid[] := '{}'; result jsonb;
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
    total := 0;
    insert into public.orders (buyer_id, store_id, total_cents, address)
    values (me, st.store_id, 1, to_jsonb(addr) - 'user_id' - 'created_at') returning id into oid;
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
    update public.orders set total_cents = total where id = oid;
    insert into public.order_events (order_id, status, actor_id, reason) values (oid, 'paid_simulated', me, 'paiement simulé');
    ids := ids || oid;
  end loop;
  delete from public.cart_items where buyer_id = me;
  result := jsonb_build_object('order_ids', to_jsonb(ids));
  perform public.idem_complete('checkout.simulated', p_key, result);
  return result;
end $$;

-- Suivi : le vendeur de la boutique fait avancer la commande, étape par étape, sans retour arrière.
create or replace function public.order_set_status(p_order uuid, p_to public.order_status, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; org uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if not iam.can_on_store('store.manage', o.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if not ((o.status = 'paid_simulated' and p_to = 'preparing') or (o.status = 'preparing' and p_to = 'shipped')
          or (o.status = 'shipped' and p_to = 'delivered')) then
    raise exception 'Transition % -> % interdite', o.status, p_to using errcode = '23514'; end if;
  update public.orders set status = p_to where id = p_order;
  insert into public.order_events (order_id, status, actor_id, reason) values (p_order, p_to, auth.uid(), p_reason);
  select organization_id into org from public.stores where id = o.store_id;
  perform iam.audit('order.status_changed', 'order', p_order, 'organization', org, p_reason,
    jsonb_build_object('from', o.status, 'to', p_to));
end $$;

revoke all on function public.address_upsert(text, text, text, text, text), public.cart_set_item(uuid, integer),
  public.checkout_simulated(uuid, text), public.order_set_status(uuid, public.order_status, text) from public, anon;
grant execute on function public.address_upsert(text, text, text, text, text), public.cart_set_item(uuid, integer),
  public.checkout_simulated(uuid, text), public.order_set_status(uuid, public.order_status, text) to authenticated;
