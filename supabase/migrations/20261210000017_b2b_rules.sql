-- E4.1 / E7 (fondations) : règles B2B natives — quantité minimale (MOQ), conditionnement et prix dégressifs par paliers.
-- Aucune valeur commerciale en dur : MOQ, conditionnement et paliers sont fixés par chaque vendeur sur ses SKU.
-- Les règles B2B ne s'appliquent qu'aux acheteurs professionnels (BUSINESS_BUYER) ; le B2C garde le prix de base.
alter table public.skus add column moq integer not null default 1 check (moq >= 1);
alter table public.skus add column pack_size integer not null default 1 check (pack_size >= 1);

create table public.sku_price_tiers (
  sku_id uuid not null references public.skus (id) on delete cascade,
  min_qty integer not null check (min_qty >= 1),
  max_qty integer check (max_qty is null or max_qty >= min_qty),
  unit_price_cents bigint not null check (unit_price_cents > 0),
  primary key (sku_id, min_qty)
);
alter table public.sku_price_tiers enable row level security;
-- Paliers visibles : aux acheteurs professionnels (pour les offres qu'ils peuvent voir) et à la boutique ; jamais au public B2C ni à l'anonyme.
create policy tiers_select on public.sku_price_tiers for select to authenticated
  using (exists (select 1 from public.skus k join public.products p on p.id = k.product_id
                 where k.id = sku_price_tiers.sku_id
                   and ((iam.buyer_kind() = 'business' and iam.product_public(p.id) and iam.audience_allows(k.audience))
                        or iam.can_on_store('store.read', p.store_id))));
grant select on public.sku_price_tiers to authenticated;

-- Prix unitaire applicable : palier correspondant pour un professionnel, sinon prix de base.
create or replace function iam.unit_price_cents(p_sku uuid, p_qty integer) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select t.unit_price_cents from public.sku_price_tiers t
      where iam.buyer_kind() = 'business' and t.sku_id = p_sku and p_qty >= t.min_qty and (t.max_qty is null or p_qty <= t.max_qty)),
    (select price_cents from public.skus where id = p_sku));
$$;

-- Message d'erreur si la quantité viole MOQ / conditionnement pour un acheteur professionnel, sinon null.
create or replace function iam.b2b_quantity_error(p_sku uuid, p_qty integer) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when iam.buyer_kind() <> 'business' then null
    when p_qty < k.moq then 'Quantité inférieure au minimum de commande (MOQ)'
    when k.pack_size > 1 and p_qty % k.pack_size <> 0 then 'La quantité doit être un multiple du conditionnement'
    else null end
  from public.skus k where k.id = p_sku;
$$;

-- Le vendeur définit MOQ, conditionnement et paliers (jsonb [{min, max, price_cents}]) tant que le produit est modifiable.
create or replace function public.sku_set_rules(p_sku uuid, p_moq integer, p_pack integer, p_tiers jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.skus; pr public.products; t record; prev_max integer; first boolean := true; has_open boolean := false;
begin
  select * into k from public.skus where id = p_sku for update;
  if k.id is null then raise exception 'SKU introuvable' using errcode = 'P0002'; end if;
  select * into pr from public.products where id = k.product_id;
  if not iam.can_on_store('store.manage', pr.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if pr.status not in ('draft', 'rejected') then raise exception 'Produit non modifiable dans cet état' using errcode = '23514'; end if;
  if p_moq < 1 or p_pack < 1 or p_moq % p_pack <> 0 then
    raise exception 'MOQ et conditionnement invalides (le MOQ doit être un multiple du conditionnement)' using errcode = '23514'; end if;
  if jsonb_typeof(coalesce(p_tiers, '[]'::jsonb)) <> 'array' then raise exception 'Paliers invalides' using errcode = '23514'; end if;
  delete from public.sku_price_tiers where sku_id = p_sku;
  for t in select (e ->> 'min')::integer as min_qty, nullif(e ->> 'max', '')::integer as max_qty, (e ->> 'price_cents')::bigint as price
           from jsonb_array_elements(coalesce(p_tiers, '[]'::jsonb)) e order by 1 loop
    if has_open then raise exception 'Palier sans plafond suivi d''un autre palier' using errcode = '23514'; end if;
    if not first and t.min_qty <> prev_max + 1 then raise exception 'Paliers : chevauchement ou trou de quantités' using errcode = '23514'; end if;
    if t.min_qty is null or t.price is null or t.price <= 0 or (t.max_qty is not null and t.max_qty < t.min_qty) then
      raise exception 'Palier invalide' using errcode = '23514'; end if;
    insert into public.sku_price_tiers (sku_id, min_qty, max_qty, unit_price_cents) values (p_sku, t.min_qty, t.max_qty, t.price);
    first := false; prev_max := t.max_qty; has_open := t.max_qty is null;
  end loop;
  update public.skus set moq = p_moq, pack_size = p_pack where id = p_sku;
end $$;

create or replace function public.cart_set_item(p_sku uuid, p_quantity integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); k public.skus; st uuid; msg text;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 999 then raise exception 'Quantité invalide' using errcode = '23514'; end if;
  if p_quantity = 0 then delete from public.cart_items where buyer_id = me and sku_id = p_sku; return; end if;
  select * into k from public.skus where id = p_sku;
  if k.id is null or not iam.product_public(k.product_id) or not iam.audience_allows(k.audience) then
    raise exception 'Article indisponible' using errcode = 'P0002'; end if;
  select store_id into st from public.products where id = k.product_id;
  msg := iam.b2b_quantity_error(p_sku, p_quantity);
  if msg is not null then raise exception '%', msg using errcode = '23514'; end if;
  if not public.feature_enabled('cart.multi_store') and exists (
       select 1 from public.cart_items c join public.skus s on s.id = c.sku_id join public.products p on p.id = s.product_id
       where c.buyer_id = me and c.sku_id <> p_sku and p.store_id <> st) then
    raise exception 'Panier mono-boutique : videz le panier ou terminez la commande en cours' using errcode = '23514'; end if;
  insert into public.cart_items (buyer_id, sku_id, quantity) values (me, p_sku, p_quantity)
  on conflict (buyer_id, sku_id) do update set quantity = excluded.quantity, updated_at = now();
end $$;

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

revoke all on function iam.unit_price_cents(uuid, integer), iam.b2b_quantity_error(uuid, integer) from public, anon;
grant execute on function iam.unit_price_cents(uuid, integer), iam.b2b_quantity_error(uuid, integer) to authenticated;
revoke all on function public.sku_set_rules(uuid, integer, integer, jsonb) from public, anon;
grant execute on function public.sku_set_rules(uuid, integer, integer, jsonb) to authenticated;
