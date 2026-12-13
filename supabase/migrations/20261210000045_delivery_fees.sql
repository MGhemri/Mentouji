-- Frais de livraison : barème configurable (zones de wilayas et tranches de poids), AUCUN montant par défaut.
-- La décision commerciale (qui paie, quand le montant s'ajoute à la commande) revient au propriétaire : ce barème fournit le calcul
-- `delivery_fee_quote`, utilisable par le panier quand cette décision sera prise. Modification : config.manage, motif, journal.
create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 80),
  wilayas text[] not null check (coalesce(array_length(wilayas, 1), 0) between 1 and 69),
  active boolean not null default true
);
create table public.delivery_fee_bands (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.delivery_zones (id) on delete cascade,
  weight_from_g integer not null check (weight_from_g >= 0),
  weight_to_g integer not null,
  fee_cents bigint not null check (fee_cents >= 0),
  check (weight_to_g > weight_from_g),
  unique (zone_id, weight_from_g)
);
alter table public.delivery_zones enable row level security;
alter table public.delivery_fee_bands enable row level security;
create policy delivery_zones_select on public.delivery_zones for select to authenticated using (active);
create policy delivery_bands_select on public.delivery_fee_bands for select to authenticated
  using (exists (select 1 from public.delivery_zones z where z.id = zone_id and z.active));
grant select on public.delivery_zones, public.delivery_fee_bands to authenticated;

create or replace function public.delivery_zone_upsert(p_name text, p_wilayas text[], p_active boolean, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare zid uuid;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'config.manage requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  insert into public.delivery_zones (name, wilayas, active) values (btrim(p_name), p_wilayas, p_active)
  on conflict (name) do update set wilayas = excluded.wilayas, active = excluded.active returning id into zid;
  perform iam.audit('delivery.zone_upserted', 'delivery_zone', zid, 'global', null, p_reason, jsonb_build_object('wilayas', p_wilayas, 'active', p_active));
  return zid;
end $$;

create or replace function public.delivery_band_upsert(p_zone uuid, p_from integer, p_to integer, p_fee_cents bigint, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare bid uuid;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'config.manage requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if exists (select 1 from public.delivery_fee_bands b where b.zone_id = p_zone and b.weight_from_g <> p_from and p_from < b.weight_to_g and p_to > b.weight_from_g) then
    raise exception 'Tranches de poids qui se chevauchent' using errcode = '23514'; end if;
  insert into public.delivery_fee_bands (zone_id, weight_from_g, weight_to_g, fee_cents) values (p_zone, p_from, p_to, p_fee_cents)
  on conflict (zone_id, weight_from_g) do update set weight_to_g = excluded.weight_to_g, fee_cents = excluded.fee_cents returning id into bid;
  perform iam.audit('delivery.band_upserted', 'delivery_band', bid, 'global', null, p_reason, jsonb_build_object('from', p_from, 'to', p_to, 'fee_cents', p_fee_cents));
  return bid;
end $$;

-- Montant indicatif pour une wilaya et un poids ; null tant que le barème ne couvre pas le cas (affiché « communiqué avant validation »).
create or replace function public.delivery_fee_quote(p_wilaya text, p_weight_g integer)
returns bigint language sql stable security definer set search_path = public, pg_temp as $$
  select min(b.fee_cents) from public.delivery_zones z join public.delivery_fee_bands b on b.zone_id = z.id
  where z.active and p_wilaya = any (z.wilayas) and p_weight_g >= b.weight_from_g and p_weight_g < b.weight_to_g
$$;

revoke all on function public.delivery_zone_upsert(text, text[], boolean, text), public.delivery_band_upsert(uuid, integer, integer, bigint, text),
  public.delivery_fee_quote(text, integer) from public, anon;
grant execute on function public.delivery_zone_upsert(text, text[], boolean, text), public.delivery_band_upsert(uuid, integer, integer, bigint, text),
  public.delivery_fee_quote(text, integer) to authenticated;
