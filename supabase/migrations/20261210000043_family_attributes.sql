-- Attributs par famille de produits (huile, miel, dattes, fromage, épices, artisanat…) configurables au back-office (config.manage, motif,
-- journal). Le producteur renseigne les valeurs de son produit dans l'assistant ; rien n'est codé en dur dans les écrans.
create type public.attribute_kind as enum ('text', 'number', 'choice', 'yesno');
create table public.category_attributes (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label_fr text not null check (length(label_fr) between 1 and 80),
  label_ar text not null check (length(label_ar) between 1 and 80),
  hint_fr text check (length(hint_fr) <= 200),
  hint_ar text check (length(hint_ar) <= 200),
  kind public.attribute_kind not null default 'text',
  options text[] not null default '{}',
  required boolean not null default false,
  position integer not null default 0,
  active boolean not null default true,
  unique (category_id, key),
  check (kind <> 'choice' or coalesce(array_length(options, 1), 0) between 2 and 30)
);
create table public.product_attribute_values (
  product_id uuid not null references public.products (id) on delete cascade,
  attribute_id uuid not null references public.category_attributes (id) on delete cascade,
  value text not null check (length(value) between 1 and 300),
  updated_at timestamptz not null default now(),
  primary key (product_id, attribute_id)
);
alter table public.category_attributes enable row level security;
alter table public.product_attribute_values enable row level security;
create policy category_attributes_select on public.category_attributes for select to anon, authenticated using (active);
create policy product_attribute_values_select on public.product_attribute_values for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
grant select on public.category_attributes, public.product_attribute_values to anon, authenticated;

create or replace function public.category_attribute_upsert(p_category uuid, p_key text, p_label_fr text, p_label_ar text, p_hint_fr text,
  p_hint_ar text, p_kind public.attribute_kind, p_options text[], p_required boolean, p_position integer, p_active boolean, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare aid uuid;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'config.manage requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  insert into public.category_attributes (category_id, key, label_fr, label_ar, hint_fr, hint_ar, kind, options, required, position, active)
  values (p_category, p_key, p_label_fr, p_label_ar, p_hint_fr, p_hint_ar, p_kind, coalesce(p_options, '{}'), p_required, p_position, p_active)
  on conflict (category_id, key) do update set label_fr = excluded.label_fr, label_ar = excluded.label_ar, hint_fr = excluded.hint_fr,
    hint_ar = excluded.hint_ar, kind = excluded.kind, options = excluded.options, required = excluded.required, position = excluded.position,
    active = excluded.active
  returning id into aid;
  perform iam.audit('catalog.attribute_upserted', 'category_attribute', aid, 'global', null, p_reason, jsonb_build_object('key', p_key, 'active', p_active));
  return aid;
end $$;

-- Enregistre (ou efface, valeur vide) la valeur d'un attribut du produit ; l'attribut doit appartenir à la famille du produit et la valeur
-- respecter son type.
create or replace function public.product_attribute_set(p_product uuid, p_attribute uuid, p_value text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.products; at public.category_attributes; v text := btrim(coalesce(p_value, ''));
begin
  select * into pr from public.products where id = p_product;
  if pr.id is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  if not iam.can_on_store('store.manage', pr.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  select * into at from public.category_attributes where id = p_attribute and category_id = pr.category_id and active;
  if at.id is null then raise exception 'Attribut inconnu pour cette famille' using errcode = '23514'; end if;
  if v = '' then
    delete from public.product_attribute_values where product_id = p_product and attribute_id = p_attribute;
    return;
  end if;
  if at.kind = 'number' and v !~ '^-?[0-9]+([.,][0-9]+)?$' then raise exception 'Nombre attendu' using errcode = '23514'; end if;
  if at.kind = 'choice' and not (v = any (at.options)) then raise exception 'Choix invalide' using errcode = '23514'; end if;
  if at.kind = 'yesno' and v not in ('yes', 'no') then raise exception 'Oui ou non attendu' using errcode = '23514'; end if;
  insert into public.product_attribute_values (product_id, attribute_id, value) values (p_product, p_attribute, v)
  on conflict (product_id, attribute_id) do update set value = excluded.value, updated_at = now();
end $$;

revoke all on function public.category_attribute_upsert(uuid, text, text, text, text, text, public.attribute_kind, text[], boolean, integer, boolean, text),
  public.product_attribute_set(uuid, uuid, text) from public, anon;
grant execute on function public.category_attribute_upsert(uuid, text, text, text, text, text, public.attribute_kind, text[], boolean, integer, boolean, text),
  public.product_attribute_set(uuid, uuid, text) to authenticated;
