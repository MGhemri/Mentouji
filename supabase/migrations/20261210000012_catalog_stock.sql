-- E2.2/E2.3 : catalogue (catégories pilotées par l'administration, produits, SKU, visibilité B2C/B2B) et stock
-- (lots, journal immuable, réservation atomique avec expiration). Aucune valeur commerciale : prix saisis par le vendeur,
-- durée de réservation lue dans la configuration versionnée (rule `stock.reservation`, paramètre `ttl_seconds`) — sans règle active,
-- la réservation est refusée (défaut sûr).

create type public.product_status as enum ('draft', 'submitted', 'active', 'rejected', 'archived');
create type public.offer_audience as enum ('b2c', 'b2b', 'both');

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z][a-z0-9-]*$'),
  parent_id uuid references public.categories (id),
  name_fr text not null check (length(btrim(name_fr)) > 0),
  name_ar text not null check (length(btrim(name_ar)) > 0),
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  category_id uuid not null references public.categories (id),
  name_fr text not null check (length(btrim(name_fr)) > 0),
  name_ar text,
  description_fr text,
  description_ar text,
  origin text,
  status public.product_status not null default 'draft',
  moderation_reason text,
  created_at timestamptz not null default now()
);
create index products_store_idx on public.products (store_id);
create table public.skus (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  code text not null check (length(btrim(code)) > 0),
  unit text not null check (length(btrim(unit)) > 0),
  net_weight_g integer check (net_weight_g is null or net_weight_g > 0),
  price_cents bigint not null check (price_cents >= 0),
  audience public.offer_audience not null default 'b2c',
  unique (product_id, code)
);
create table public.stock_lots (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.skus (id) on delete cascade,
  lot_code text not null check (length(btrim(lot_code)) > 0),
  quantity_on_hand integer not null default 0 check (quantity_on_hand >= 0),
  best_before date,
  unique (sku_id, lot_code)
);
create table public.inventory_movements (
  id bigint generated always as identity primary key,
  lot_id uuid not null references public.stock_lots (id),
  delta integer not null check (delta <> 0),
  kind text not null check (kind in ('receipt', 'adjustment', 'consumption')),
  reason text not null check (length(btrim(reason)) > 0),
  actor_id uuid references public.profiles (id),
  at timestamptz not null default now()
);
create trigger movements_immutable before update or delete on public.inventory_movements
  for each row execute function iam.forbid_change();
create type public.reservation_status as enum ('active', 'released', 'consumed', 'expired');
create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.skus (id),
  buyer_id uuid not null references public.profiles (id),
  quantity integer not null check (quantity > 0),
  status public.reservation_status not null default 'active',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index reservations_sku_active on public.stock_reservations (sku_id) where status = 'active';

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.skus enable row level security;
alter table public.stock_lots enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.stock_reservations enable row level security;

-- Visibilité publique : produit actif d'une boutique active d'une organisation validée, selon l'audience de l'acheteur.
create or replace function iam.buyer_kind() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when exists (select 1 from iam.effective_assignments() ea where ea.role = 'BUSINESS_BUYER')
              then 'business' else 'individual' end;
$$;
create or replace function iam.product_public(p_product uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.products p join public.stores s on s.id = p.store_id
                 where p.id = p_product and p.status = 'active' and s.status = 'active' and iam.org_validated(s.organization_id));
$$;
create or replace function iam.audience_allows(a public.offer_audience) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select a = 'both' or (a = 'b2c' and iam.buyer_kind() = 'individual') or (a = 'b2b' and iam.buyer_kind() = 'business');
$$;

create policy categories_select_public on public.categories for select to anon using (active);
create policy categories_select on public.categories for select to authenticated
  using (active or iam.can_global('config.read'));
create policy products_select_public on public.products for select to anon using (iam.product_public(id));
create policy products_select on public.products for select to authenticated
  using (iam.product_public(id) or iam.can_on_store('store.read', store_id));
create policy skus_select_public on public.skus for select to anon
  using (iam.product_public(product_id) and iam.audience_allows(audience));
create policy skus_select on public.skus for select to authenticated
  using ((iam.product_public(product_id) and iam.audience_allows(audience))
         or exists (select 1 from public.products p where p.id = skus.product_id and iam.can_on_store('store.read', p.store_id)));
create policy lots_select on public.stock_lots for select to authenticated
  using (exists (select 1 from public.skus k join public.products p on p.id = k.product_id
                 where k.id = stock_lots.sku_id and iam.can_on_store('store.read', p.store_id)));
create policy movements_select on public.inventory_movements for select to authenticated
  using (exists (select 1 from public.stock_lots l join public.skus k on k.id = l.sku_id join public.products p on p.id = k.product_id
                 where l.id = inventory_movements.lot_id and iam.can_on_store('store.read', p.store_id)));
create policy reservations_select on public.stock_reservations for select to authenticated
  using (buyer_id = auth.uid());
grant select on public.categories, public.products, public.skus to anon, authenticated;
grant select on public.stock_lots, public.inventory_movements, public.stock_reservations to authenticated;

-- Écritures par RPC uniquement. Un vendeur gère les produits de ses boutiques tant que l'organisation est exploitable.
create or replace function public.category_upsert(p_slug text, p_parent uuid, p_name_fr text, p_name_ar text, p_active boolean, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare cid uuid;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'config.manage requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  insert into public.categories (slug, parent_id, name_fr, name_ar, active) values (p_slug, p_parent, p_name_fr, p_name_ar, p_active)
  on conflict (slug) do update set parent_id = excluded.parent_id, name_fr = excluded.name_fr, name_ar = excluded.name_ar, active = excluded.active
  returning id into cid;
  perform iam.audit('catalog.category_upserted', 'category', cid, 'global', null, p_reason, jsonb_build_object('active', p_active));
  return cid;
end $$;

create or replace function public.product_create(p_store uuid, p_category uuid, p_name_fr text, p_name_ar text, p_description_fr text, p_description_ar text, p_origin text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid; org uuid;
begin
  select organization_id into org from public.stores where id = p_store;
  if org is null or not iam.can_on_store('store.manage', p_store) or not iam.org_operable(org) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if not exists (select 1 from public.categories where id = p_category and active) then
    raise exception 'Catégorie inactive ou inconnue' using errcode = '23514'; end if;
  insert into public.products (store_id, category_id, name_fr, name_ar, description_fr, description_ar, origin)
  values (p_store, p_category, p_name_fr, p_name_ar, p_description_fr, p_description_ar, p_origin) returning id into pid;
  perform iam.audit('catalog.product_created', 'product', pid, 'organization', org, null, '{}'::jsonb);
  return pid;
end $$;

create or replace function public.sku_upsert(p_product uuid, p_code text, p_unit text, p_net_weight_g integer, p_price_cents bigint, p_audience public.offer_audience)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sid uuid; pr public.products;
begin
  select * into pr from public.products where id = p_product for update;
  if pr.id is null or not iam.can_on_store('store.manage', pr.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if pr.status not in ('draft', 'rejected') then raise exception 'Produit non modifiable dans cet état' using errcode = '23514'; end if;
  insert into public.skus (product_id, code, unit, net_weight_g, price_cents, audience) values (p_product, p_code, p_unit, p_net_weight_g, p_price_cents, p_audience)
  on conflict (product_id, code) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience
  returning id into sid;
  return sid;
end $$;

-- Cycle de modération : draft/rejected -> submitted (vendeur) ; submitted -> active/rejected (modérateur, motif) ; active -> archived.
create or replace function public.product_set_status(p_product uuid, p_to public.product_status, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.products; org uuid; ok boolean := false;
begin
  select * into pr from public.products where id = p_product for update;
  if pr.id is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  select organization_id into org from public.stores where id = pr.store_id;
  if pr.status in ('draft', 'rejected') and p_to = 'submitted' then
    if not iam.can_on_store('store.manage', pr.store_id) or not iam.org_validated(org) then
      raise exception 'Organisation validée et store.manage requis' using errcode = '42501'; end if;
    if not exists (select 1 from public.skus where product_id = p_product) then
      raise exception 'Au moins un SKU est requis' using errcode = '23514'; end if;
    ok := true;
  elsif pr.status = 'submitted' and p_to in ('active', 'rejected') then
    if not iam.can_on_store('store.moderate', pr.store_id) then raise exception 'store.moderate requis' using errcode = '42501'; end if;
    if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
    ok := true;
  elsif pr.status = 'active' and p_to = 'archived' then
    if not (iam.can_on_store('store.manage', pr.store_id) or iam.can_on_store('store.moderate', pr.store_id)) then
      raise exception 'Droit requis' using errcode = '42501'; end if;
    ok := true;
  end if;
  if not ok then raise exception 'Transition % -> % interdite', pr.status, p_to using errcode = '23514'; end if;
  update public.products set status = p_to, moderation_reason = case when p_to in ('active', 'rejected') then p_reason else moderation_reason end where id = p_product;
  perform iam.audit('catalog.product_status', 'product', p_product, 'organization', org, p_reason,
    jsonb_build_object('from', pr.status, 'to', p_to));
end $$;

-- Stock : entrée en stock / ajustement par le vendeur (jamais négatif), journal immuable.
create or replace function public.stock_adjust(p_sku uuid, p_lot_code text, p_delta integer, p_best_before date, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.skus; pr public.products; lid uuid; q integer;
begin
  select * into k from public.skus where id = p_sku for update;
  if k.id is null then raise exception 'SKU introuvable' using errcode = 'P0002'; end if;
  select * into pr from public.products where id = k.product_id;
  if not iam.can_on_store('store.manage', pr.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_delta = 0 or p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Variation et motif obligatoires' using errcode = '23514'; end if;
  insert into public.stock_lots (sku_id, lot_code, quantity_on_hand, best_before) values (p_sku, p_lot_code, 0, p_best_before)
  on conflict (sku_id, lot_code) do nothing;
  select id, quantity_on_hand into lid, q from public.stock_lots where sku_id = p_sku and lot_code = p_lot_code for update;
  if q + p_delta < 0 then raise exception 'Stock insuffisant' using errcode = '23514'; end if;
  update public.stock_lots set quantity_on_hand = q + p_delta, best_before = coalesce(p_best_before, best_before) where id = lid;
  insert into public.inventory_movements (lot_id, delta, kind, reason, actor_id)
  values (lid, p_delta, case when p_delta > 0 then 'receipt' else 'adjustment' end, p_reason, auth.uid());
  return lid;
end $$;

create or replace function iam.available_stock(p_sku uuid) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sum(quantity_on_hand) from public.stock_lots where sku_id = p_sku), 0)::integer
       - coalesce((select sum(quantity) from public.stock_reservations where sku_id = p_sku and status = 'active' and expires_at > now()), 0)::integer;
$$;

-- Réservation atomique : verrou du SKU -> contrôle de disponibilité -> réservation. Durée issue de la configuration versionnée.
create or replace function public.stock_reserve(p_sku uuid, p_quantity integer)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); k public.skus; rid uuid; ttl integer; rule public.config_rule_versions;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'Quantité invalide' using errcode = '23514'; end if;
  select * into k from public.skus where id = p_sku for update;
  if k.id is null or not iam.product_public(k.product_id) or not iam.audience_allows(k.audience) then
    raise exception 'Article indisponible' using errcode = 'P0002'; end if;
  rule := public.config_resolve('stock.reservation', now(), '{}'::jsonb);
  ttl := (rule.params ->> 'ttl_seconds')::integer;
  if rule.id is null or ttl is null or ttl < 1 then
    raise exception 'Durée de réservation non configurée' using errcode = '23514'; end if;
  if iam.available_stock(p_sku) < p_quantity then raise exception 'Stock insuffisant' using errcode = '23514'; end if;
  insert into public.stock_reservations (sku_id, buyer_id, quantity, expires_at)
  values (p_sku, me, p_quantity, now() + make_interval(secs => ttl)) returning id into rid;
  return rid;
end $$;

create or replace function public.stock_release(p_reservation uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.stock_reservations set status = 'released' where id = p_reservation and buyer_id = auth.uid() and status = 'active';
  if not found then raise exception 'Réservation introuvable ou terminée' using errcode = 'P0002'; end if;
end $$;

-- Consommation (confirmation de commande, côté serveur) : décrémente les lots par péremption croissante (FEFO), journalise.
create or replace function public.stock_consume(p_reservation uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.stock_reservations; left_qty integer; l record; take integer;
begin
  select * into r from public.stock_reservations where id = p_reservation for update;
  if r.id is null or r.status <> 'active' or r.expires_at <= now() then
    raise exception 'Réservation invalide ou expirée' using errcode = '23514'; end if;
  perform 1 from public.skus where id = r.sku_id for update;
  left_qty := r.quantity;
  for l in select id, quantity_on_hand from public.stock_lots where sku_id = r.sku_id and quantity_on_hand > 0
           order by best_before nulls last, lot_code for update loop
    exit when left_qty = 0;
    take := least(l.quantity_on_hand, left_qty);
    update public.stock_lots set quantity_on_hand = quantity_on_hand - take where id = l.id;
    insert into public.inventory_movements (lot_id, delta, kind, reason, actor_id) values (l.id, -take, 'consumption', 'réservation ' || r.id, null);
    left_qty := left_qty - take;
  end loop;
  if left_qty > 0 then raise exception 'Stock insuffisant' using errcode = '23514'; end if;
  update public.stock_reservations set status = 'consumed' where id = r.id;
end $$;

create or replace function public.stock_expire_due() returns integer
language sql security definer set search_path = public, pg_temp as $$
  with d as (update public.stock_reservations set status = 'expired' where status = 'active' and expires_at <= now() returning 1)
  select count(*)::integer from d;
$$;

revoke all on function public.category_upsert(text, uuid, text, text, boolean, text),
  public.product_create(uuid, uuid, text, text, text, text, text),
  public.sku_upsert(uuid, text, text, integer, bigint, public.offer_audience),
  public.product_set_status(uuid, public.product_status, text),
  public.stock_adjust(uuid, text, integer, date, text),
  public.stock_reserve(uuid, integer), public.stock_release(uuid), public.stock_consume(uuid), public.stock_expire_due(),
  iam.buyer_kind(), iam.product_public(uuid), iam.audience_allows(public.offer_audience), iam.available_stock(uuid)
  from public, anon, authenticated;
grant execute on function public.category_upsert(text, uuid, text, text, boolean, text),
  public.product_create(uuid, uuid, text, text, text, text, text),
  public.sku_upsert(uuid, text, text, integer, bigint, public.offer_audience),
  public.product_set_status(uuid, public.product_status, text),
  public.stock_adjust(uuid, text, integer, date, text),
  public.stock_reserve(uuid, integer), public.stock_release(uuid) to authenticated;
-- Politiques RLS évaluées avec les droits de l'appelant : les aides doivent être exécutables par anon/authenticated.
grant execute on function iam.buyer_kind(), iam.product_public(uuid), iam.audience_allows(public.offer_audience) to anon, authenticated;
grant execute on function public.stock_consume(uuid), public.stock_expire_due() to service_role;
