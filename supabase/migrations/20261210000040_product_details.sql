-- Fiche produit en volets : détails du produit (accroche, description, passeport terroir, composition, vente, colis).
-- Les champs « origine », « savoir-faire » et « saison » restent vides par défaut : la fiche reprend alors ceux de la boutique
-- (le producteur ne les ressaisit pas, il peut seulement les surcharger). Enregistrement par volet, brouillon à chaque étape.

create table public.product_details (
  product_id uuid primary key references public.products (id) on delete cascade,
  tagline_fr text check (length(tagline_fr) <= 140),
  tagline_ar text check (length(tagline_ar) <= 140),
  description_fr text check (length(description_fr) <= 3000),
  description_ar text check (length(description_ar) <= 3000),
  variety text check (length(variety) <= 80),
  origin_place text check (length(origin_place) <= 120),
  know_how_fr text check (length(know_how_fr) <= 600),
  know_how_ar text check (length(know_how_ar) <= 600),
  season_fr text check (length(season_fr) <= 120),
  season_ar text check (length(season_ar) <= 120),
  ingredients_fr text check (length(ingredients_fr) <= 1000),
  ingredients_ar text check (length(ingredients_ar) <= 1000),
  allergens text[] not null default '{}' check (cardinality(allergens) <= 14),
  allergens_none boolean not null default false,
  additives_fr text check (length(additives_fr) <= 300),
  nutrition_fr text check (length(nutrition_fr) <= 600),
  storage_fr text check (length(storage_fr) <= 300),
  storage_ar text check (length(storage_ar) <= 300),
  availability text not null default 'in_stock' check (availability in ('in_stock', 'seasonal', 'preorder', 'sold_out_until_harvest')),
  season_from date,
  season_to date,
  moq integer check (moq is null or moq between 1 and 100000),
  prep_days integer check (prep_days is null or prep_days between 0 and 60),
  pack_weight_g integer check (pack_weight_g is null or pack_weight_g between 1 and 100000),
  pack_length_cm integer check (pack_length_cm is null or pack_length_cm between 1 and 300),
  pack_width_cm integer check (pack_width_cm is null or pack_width_cm between 1 and 300),
  pack_height_cm integer check (pack_height_cm is null or pack_height_cm between 1 and 300),
  fragile boolean not null default false,
  cold_chain boolean not null default false,
  liquid boolean not null default false,
  steps_done text[] not null default '{}',
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  check (season_from is null or season_to is null or season_from <= season_to)
);
alter table public.product_details enable row level security;
-- Même visibilité que le produit lui-même (la politique de products s'applique à la sous-requête).
create policy product_details_select on public.product_details for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
grant select on public.product_details to anon, authenticated;

create or replace function public.product_details_save(p_product uuid, p_patch jsonb, p_step text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  k text; st uuid; org uuid;
  text_keys text[] := array['tagline_fr','tagline_ar','description_fr','description_ar','variety','origin_place','know_how_fr','know_how_ar',
    'season_fr','season_ar','ingredients_fr','ingredients_ar','additives_fr','nutrition_fr','storage_fr','storage_ar'];
  int_keys text[] := array['moq','prep_days','pack_weight_g','pack_length_cm','pack_width_cm','pack_height_cm'];
  bool_keys text[] := array['allergens_none','fragile','cold_chain','liquid'];
  date_keys text[] := array['season_from','season_to'];
begin
  select store_id into st from public.products where id = p_product;
  if st is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  select organization_id into org from public.stores where id = st;
  if auth.uid() is null or not iam.can_on_store('store.manage', st) or not iam.org_operable(org) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'Valeurs invalides' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    if not (k = any (text_keys || int_keys || bool_keys || date_keys || array['allergens','availability'])) then
      raise exception 'Champ inconnu : %', k using errcode = '22023'; end if;
  end loop;
  insert into public.product_details (product_id) values (p_product) on conflict (product_id) do nothing;
  -- Textes
  foreach k in array text_keys loop
    if p_patch ? k then
      execute format('update public.product_details set %I = nullif(btrim($1), '''') where product_id = $2', k)
        using p_patch ->> k, p_product;
    end if;
  end loop;
  foreach k in array int_keys loop
    if p_patch ? k then
      execute format('update public.product_details set %I = $1 where product_id = $2', k)
        using (p_patch ->> k)::integer, p_product;
    end if;
  end loop;
  foreach k in array bool_keys loop
    if p_patch ? k then
      execute format('update public.product_details set %I = $1 where product_id = $2', k)
        using coalesce((p_patch ->> k)::boolean, false), p_product;
    end if;
  end loop;
  foreach k in array date_keys loop
    if p_patch ? k then
      execute format('update public.product_details set %I = $1 where product_id = $2', k)
        using (p_patch ->> k)::date, p_product;
    end if;
  end loop;
  if p_patch ? 'allergens' then
    update public.product_details set allergens = coalesce(array(select jsonb_array_elements_text(p_patch -> 'allergens')), '{}')
     where product_id = p_product;
  end if;
  if p_patch ? 'availability' then
    update public.product_details set availability = p_patch ->> 'availability' where product_id = p_product;
  end if;
  update public.product_details set
    steps_done = case when p_step is not null and length(p_step) <= 20 and not (p_step = any (steps_done)) then steps_done || p_step else steps_done end,
    updated_by = auth.uid(), updated_at = now()
  where product_id = p_product;
  perform iam.audit('product.details_saved', 'product', p_product, 'organization', org, null,
    jsonb_build_object('step', p_step, 'fields', (select jsonb_agg(x) from jsonb_object_keys(p_patch) x)));
end $$;
revoke all on function public.product_details_save(uuid, jsonb, text) from public, anon;
grant execute on function public.product_details_save(uuid, jsonb, text) to authenticated;
