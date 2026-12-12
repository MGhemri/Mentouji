-- Boutique virtuelle du producteur : profil public (histoire, origine, savoir-faire, labels, livraison) et contact privé (téléphone).
-- Les fiches produit reprennent ces données (elles restent liées à la boutique). Enregistrement par volets : chaque appel
-- ne modifie que les champs transmis (brouillon enregistré à chaque étape). Les labels déclarés restent « non vérifiés » :
-- la vérification sur justificatif est faite par Mentouji. Les photos (stockage privé/public) viendront dans une version suivante.

create table public.store_profiles (
  store_id uuid primary key references public.stores (id) on delete cascade,
  tagline_fr text check (length(tagline_fr) <= 140),
  tagline_ar text check (length(tagline_ar) <= 140),
  story_fr text check (length(story_fr) <= 2000),
  story_ar text check (length(story_ar) <= 2000),
  wilaya text check (length(wilaya) <= 60),
  commune text check (length(commune) <= 80),
  place text check (length(place) <= 120),
  organic boolean not null default false,
  know_how_fr text check (length(know_how_fr) <= 600),
  know_how_ar text check (length(know_how_ar) <= 600),
  season_fr text check (length(season_fr) <= 120),
  season_ar text check (length(season_ar) <= 120),
  labels text[] not null default '{}' check (cardinality(labels) <= 10),
  labels_verified boolean not null default false,
  lead_time_days integer check (lead_time_days between 0 and 60),
  delivery_wilayas text[] not null default '{}' check (cardinality(delivery_wilayas) <= 58),
  steps_done text[] not null default '{}',
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
alter table public.store_profiles enable row level security;
-- Lecture : profil public d'une boutique active et validée, ou membre de la boutique.
create policy store_profiles_select on public.store_profiles for select to anon, authenticated
  using (exists (select 1 from public.stores s where s.id = store_id and s.status = 'active' and iam.org_validated(s.organization_id))
         or (auth.uid() is not null and iam.can_on_store('store.read', store_id)));
grant select on public.store_profiles to anon, authenticated;

create table public.store_private (
  store_id uuid primary key references public.stores (id) on delete cascade,
  phone text check (phone ~ '^\+?[0-9 ]{8,16}$'),
  updated_at timestamptz not null default now()
);
alter table public.store_private enable row level security;
create policy store_private_select on public.store_private for select to authenticated
  using (iam.can_on_store('store.read', store_id));
grant select on public.store_private to authenticated;

-- Enregistrement partiel d'un volet. Seules les clés connues sont acceptées ; tout autre champ est refusé.
create or replace function public.store_profile_save(p_store uuid, p_patch jsonb, p_step text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  k text; allowed text[] := array['tagline_fr','tagline_ar','story_fr','story_ar','wilaya','commune','place','organic',
    'know_how_fr','know_how_ar','season_fr','season_ar','labels','lead_time_days','delivery_wilayas'];
  org uuid;
begin
  select organization_id into org from public.stores where id = p_store;
  if org is null or auth.uid() is null or not iam.can_on_store('store.manage', p_store) or not iam.org_operable(org) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'Valeurs invalides' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    if not (k = any (allowed)) then raise exception 'Champ inconnu : %', k using errcode = '22023'; end if;
  end loop;
  insert into public.store_profiles (store_id) values (p_store) on conflict (store_id) do nothing;
  update public.store_profiles set
    tagline_fr = case when p_patch ? 'tagline_fr' then nullif(btrim(p_patch ->> 'tagline_fr'), '') else tagline_fr end,
    tagline_ar = case when p_patch ? 'tagline_ar' then nullif(btrim(p_patch ->> 'tagline_ar'), '') else tagline_ar end,
    story_fr = case when p_patch ? 'story_fr' then nullif(btrim(p_patch ->> 'story_fr'), '') else story_fr end,
    story_ar = case when p_patch ? 'story_ar' then nullif(btrim(p_patch ->> 'story_ar'), '') else story_ar end,
    wilaya = case when p_patch ? 'wilaya' then nullif(btrim(p_patch ->> 'wilaya'), '') else wilaya end,
    commune = case when p_patch ? 'commune' then nullif(btrim(p_patch ->> 'commune'), '') else commune end,
    place = case when p_patch ? 'place' then nullif(btrim(p_patch ->> 'place'), '') else place end,
    organic = case when p_patch ? 'organic' then coalesce((p_patch ->> 'organic')::boolean, false) else organic end,
    know_how_fr = case when p_patch ? 'know_how_fr' then nullif(btrim(p_patch ->> 'know_how_fr'), '') else know_how_fr end,
    know_how_ar = case when p_patch ? 'know_how_ar' then nullif(btrim(p_patch ->> 'know_how_ar'), '') else know_how_ar end,
    season_fr = case when p_patch ? 'season_fr' then nullif(btrim(p_patch ->> 'season_fr'), '') else season_fr end,
    season_ar = case when p_patch ? 'season_ar' then nullif(btrim(p_patch ->> 'season_ar'), '') else season_ar end,
    labels = case when p_patch ? 'labels' then coalesce(array(select jsonb_array_elements_text(p_patch -> 'labels')), '{}') else labels end,
    -- Modifier les labels remet la vérification à zéro : seul Mentouji la valide sur justificatif.
    labels_verified = case when p_patch ? 'labels' then false else labels_verified end,
    lead_time_days = case when p_patch ? 'lead_time_days' then (p_patch ->> 'lead_time_days')::integer else lead_time_days end,
    delivery_wilayas = case when p_patch ? 'delivery_wilayas' then coalesce(array(select jsonb_array_elements_text(p_patch -> 'delivery_wilayas')), '{}') else delivery_wilayas end,
    steps_done = case when p_step is not null and length(p_step) <= 20 and not (p_step = any (steps_done)) then steps_done || p_step else steps_done end,
    updated_by = auth.uid(), updated_at = now()
  where store_id = p_store;
  perform iam.audit('store.profile_saved', 'store', p_store, 'organization', org, null,
    jsonb_build_object('step', p_step, 'fields', (select jsonb_agg(x) from jsonb_object_keys(p_patch) x)));
end $$;

create or replace function public.store_phone_set(p_store uuid, p_phone text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare org uuid;
begin
  select organization_id into org from public.stores where id = p_store;
  if org is null or auth.uid() is null or not iam.can_on_store('store.manage', p_store) or not iam.org_operable(org) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  insert into public.store_private (store_id, phone) values (p_store, nullif(btrim(p_phone), ''))
    on conflict (store_id) do update set phone = excluded.phone, updated_at = now();
  perform iam.audit('store.phone_saved', 'store', p_store, 'organization', org, null, '{}'::jsonb);
end $$;

revoke all on function public.store_profile_save(uuid, jsonb, text), public.store_phone_set(uuid, text) from public, anon;
grant execute on function public.store_profile_save(uuid, jsonb, text), public.store_phone_set(uuid, text) to authenticated;
