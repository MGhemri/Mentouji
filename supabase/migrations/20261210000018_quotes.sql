-- E4.2 : devis professionnel versionné (B2B-01) — demande, offre du vendeur (versions immuables), acceptation atomique
-- (version courante, non expirée, organisation destinataire) qui crée la commande au prix négocié (paiement SIMULÉ).
-- Activé par le drapeau « business.quotes » (désactivé par défaut). Corrige aussi le drapeau du panier multi-boutiques :
-- il suit désormais les drapeaux administrés logistics.multi_store.b2c / .b2b (D-V5).
insert into public.permissions (key, description) values
  ('quote.request', 'Demander et accepter un devis au nom de son organisation professionnelle'),
  ('quote.respond', 'Répondre aux demandes de devis de sa boutique');
insert into public.role_permissions (role, permission) values ('BUSINESS_BUYER', 'quote.request'), ('SELLER', 'quote.respond');

create type public.quote_status as enum ('requested', 'sent', 'accepted', 'declined');
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  buyer_org_id uuid not null references public.organizations (id),
  store_id uuid not null references public.stores (id),
  requested_by uuid not null references public.profiles (id),
  requested_lines jsonb not null,
  status public.quote_status not null default 'requested',
  current_version integer not null default 0,
  order_id uuid references public.orders (id),
  created_at timestamptz not null default now()
);
create table public.quote_versions (
  quote_id uuid not null references public.quotes (id) on delete cascade,
  version integer not null,
  valid_until timestamptz not null,
  total_cents bigint not null check (total_cents > 0),
  lines jsonb not null,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (quote_id, version)
);
create trigger quote_versions_immutable before update or delete on public.quote_versions
  for each row execute function iam.forbid_change();

alter table public.quotes enable row level security;
alter table public.quote_versions enable row level security;
create policy quotes_select on public.quotes for select to authenticated
  using (iam.can_on_org('org.read', buyer_org_id) or iam.can_on_store('store.read', store_id));
create policy quote_versions_select on public.quote_versions for select to authenticated
  using (exists (select 1 from public.quotes q where q.id = quote_versions.quote_id
                 and (iam.can_on_org('org.read', q.buyer_org_id) or iam.can_on_store('store.read', q.store_id))));
grant select on public.quotes, public.quote_versions to authenticated;

create or replace function public.quote_request(p_org uuid, p_store uuid, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare qid uuid; l jsonb; n integer := 0;
begin
  if auth.uid() is null or not iam.can_on_org('quote.request', p_org) then
    raise exception 'quote.request requis' using errcode = '42501'; end if;
  if not public.feature_enabled('business.quotes') then raise exception 'Devis non activés' using errcode = '23514'; end if;
  if not iam.org_validated(p_org) then raise exception 'Organisation non validée' using errcode = '23514'; end if;
  if not exists (select 1 from public.stores s where s.id = p_store and s.status = 'active') then
    raise exception 'Boutique indisponible' using errcode = 'P0002'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'Lignes invalides' using errcode = '23514'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    n := n + 1;
    if (l ->> 'qty')::integer is null or (l ->> 'qty')::integer < 1 or not exists (
         select 1 from public.skus k join public.products p on p.id = k.product_id
         where k.id = (l ->> 'sku_id')::uuid and p.store_id = p_store and p.status = 'active' and k.audience in ('b2b', 'both')) then
      raise exception 'Ligne % invalide : article indisponible pour cette boutique ou quantité incorrecte', n using errcode = '23514'; end if;
  end loop;
  insert into public.quotes (buyer_org_id, store_id, requested_by, requested_lines)
  values (p_org, p_store, auth.uid(), p_lines) returning id into qid;
  perform iam.audit('quote.requested', 'quote', qid, 'organization', p_org, null, '{}'::jsonb);
  return qid;
end $$;

-- Offre : chaque envoi crée une NOUVELLE version immuable (l'ancienne est remplacée) ; le total est calculé par la base.
create or replace function public.quote_send(p_quote uuid, p_prices jsonb, p_valid_until timestamptz)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.quotes; l jsonb; lines jsonb := '[]'; total bigint := 0; price bigint; qty integer; v integer; k public.skus;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null then raise exception 'Devis introuvable' using errcode = 'P0002'; end if;
  if not iam.can_on_store('quote.respond', q.store_id) then raise exception 'quote.respond requis' using errcode = '42501'; end if;
  if q.status not in ('requested', 'sent') then raise exception 'Devis clos' using errcode = '23514'; end if;
  if p_valid_until <= now() then raise exception 'Date de validité dépassée' using errcode = '23514'; end if;
  for l in select * from jsonb_array_elements(q.requested_lines) loop
    select * into k from public.skus where id = (l ->> 'sku_id')::uuid;
    qty := (l ->> 'qty')::integer;
    price := (p_prices ->> (l ->> 'sku_id'))::bigint;
    if price is null or price <= 0 then raise exception 'Prix manquant ou invalide pour %', k.code using errcode = '23514'; end if;
    lines := lines || jsonb_build_array(jsonb_build_object('sku_id', k.id, 'code', k.code, 'qty', qty, 'unit_price_cents', price));
    total := total + price * qty;
  end loop;
  v := q.current_version + 1;
  insert into public.quote_versions (quote_id, version, valid_until, total_cents, lines, created_by)
  values (p_quote, v, p_valid_until, total, lines, auth.uid());
  update public.quotes set status = 'sent', current_version = v where id = p_quote;
  perform iam.audit('quote.sent', 'quote', p_quote, 'organization', q.buyer_org_id, null, jsonb_build_object('version', v));
  return v;
end $$;

create or replace function public.quote_decline(p_quote uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not iam.can_on_org('quote.request', q.buyer_org_id) then raise exception 'quote.request requis' using errcode = '42501'; end if;
  if q.status not in ('requested', 'sent') then raise exception 'Devis clos' using errcode = '23514'; end if;
  update public.quotes set status = 'declined' where id = p_quote;
  perform iam.audit('quote.declined', 'quote', p_quote, 'organization', q.buyer_org_id, null, '{}'::jsonb);
end $$;

-- Acceptation atomique : version COURANTE, devis ENVOYÉ, non expiré, organisation destinataire ; idempotente par clé.
create or replace function public.quote_accept(p_quote uuid, p_version integer, p_address uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); q public.quotes; v public.quote_versions; addr public.buyer_addresses; claim jsonb; it jsonb; oid uuid;
        rid uuid; result jsonb;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  claim := public.idem_claim('quote.accept', p_key, md5(p_quote::text || ':' || p_version || ':' || p_address::text));
  if claim ->> 'state' = 'replay' then return claim -> 'response'; end if;
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not iam.can_on_org('quote.request', q.buyer_org_id) then raise exception 'quote.request requis' using errcode = '42501'; end if;
  if q.status <> 'sent' then raise exception 'Devis non envoyé ou déjà clos' using errcode = '23514'; end if;
  if p_version <> q.current_version then raise exception 'Version périmée du devis' using errcode = '23514'; end if;
  select * into v from public.quote_versions where quote_id = p_quote and version = p_version;
  if v.valid_until <= now() then raise exception 'Devis expiré' using errcode = '23514'; end if;
  select * into addr from public.buyer_addresses where id = p_address and user_id = me;
  if addr.id is null then raise exception 'Adresse introuvable' using errcode = 'P0002'; end if;
  insert into public.orders (buyer_id, store_id, total_cents, address) values (me, q.store_id, v.total_cents, to_jsonb(addr) - 'user_id' - 'created_at')
  returning id into oid;
  for it in select * from jsonb_array_elements(v.lines) order by (value ->> 'sku_id') loop
    rid := public.stock_reserve((it ->> 'sku_id')::uuid, (it ->> 'qty')::integer);
    perform public.stock_consume(rid);
    insert into public.order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity)
    select oid, k.id, k.code, p.name_fr, (it ->> 'unit_price_cents')::bigint, (it ->> 'qty')::integer
    from public.skus k join public.products p on p.id = k.product_id where k.id = (it ->> 'sku_id')::uuid;
  end loop;
  insert into public.order_events (order_id, status, actor_id, reason) values (oid, 'paid_simulated', me, 'devis accepté (paiement simulé)');
  update public.quotes set status = 'accepted', order_id = oid where id = p_quote;
  perform iam.audit('quote.accepted', 'quote', p_quote, 'organization', q.buyer_org_id, null, jsonb_build_object('version', p_version, 'order', oid));
  result := jsonb_build_object('order_id', oid);
  perform public.idem_complete('quote.accept', p_key, result);
  return result;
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
  if not public.feature_enabled('logistics.multi_store.' || case when iam.buyer_kind() = 'business' then 'b2b' else 'b2c' end) and exists (
       select 1 from public.cart_items c join public.skus s on s.id = c.sku_id join public.products p on p.id = s.product_id
       where c.buyer_id = me and c.sku_id <> p_sku and p.store_id <> st) then
    raise exception 'Panier mono-boutique : videz le panier ou terminez la commande en cours' using errcode = '23514'; end if;
  insert into public.cart_items (buyer_id, sku_id, quantity) values (me, p_sku, p_quantity)
  on conflict (buyer_id, sku_id) do update set quantity = excluded.quantity, updated_at = now();
end $$;

revoke all on function public.quote_request(uuid, uuid, jsonb), public.quote_send(uuid, jsonb, timestamptz),
  public.quote_decline(uuid), public.quote_accept(uuid, integer, uuid, text) from public, anon;
grant execute on function public.quote_request(uuid, uuid, jsonb), public.quote_send(uuid, jsonb, timestamptz),
  public.quote_decline(uuid), public.quote_accept(uuid, integer, uuid, text) to authenticated;
