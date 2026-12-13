-- Photos produit : bucket public `produits` (les images publiées sont publiques ; chemins non devinables), enregistrées d'abord
-- dans product_photos (même principe que les justificatifs). Minimum de photos dont l'étiquette : réglage `product_min_photos`.
insert into public.iam_settings (key, int_value) values ('product_min_photos', 3) on conflict (key) do nothing;
insert into public.iam_settings (key, int_value) values ('max_photo_bytes', 5242880) on conflict (key) do nothing;

create type public.photo_kind as enum ('main', 'label', 'extra');
create table public.product_photos (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  kind public.photo_kind not null default 'extra',
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes > 0),
  position integer not null default 0,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check (storage_path = product_id::text || '/' || id::text)
);
create index product_photos_product_idx on public.product_photos (product_id, position);
alter table public.product_photos enable row level security;
create policy product_photos_select on public.product_photos for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
grant select on public.product_photos to anon, authenticated;

create or replace function public.product_photo_register(p_product uuid, p_id uuid, p_kind public.photo_kind, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare st uuid; max_bytes integer; pos integer; pid uuid := coalesce(p_id, gen_random_uuid());
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select store_id into st from public.products where id = p_product;
  if st is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  if not iam.can_on_store('store.manage', st) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  select int_value into max_bytes from public.iam_settings where key = 'max_photo_bytes';
  if p_size > coalesce(max_bytes, 5242880) then raise exception 'Image trop volumineuse' using errcode = '23514'; end if;
  if (select count(*) from public.product_photos where product_id = p_product) >= 12 then
    raise exception 'Douze photos au maximum' using errcode = '23514'; end if;
  if p_kind in ('main', 'label') then delete from public.product_photos where product_id = p_product and kind = p_kind; end if;
  select coalesce(max(position), 0) + 1 into pos from public.product_photos where product_id = p_product;
  insert into public.product_photos (id, product_id, kind, storage_path, mime_type, size_bytes, position, created_by)
  values (pid, p_product, p_kind, p_product::text || '/' || pid::text, p_mime, p_size, pos, auth.uid());
  return pid;
end $$;

create or replace function public.product_photo_remove(p_photo uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare ph public.product_photos; st uuid;
begin
  select * into ph from public.product_photos where id = p_photo;
  if ph.id is null then raise exception 'Photo introuvable' using errcode = 'P0002'; end if;
  select store_id into st from public.products where id = ph.product_id;
  if not iam.can_on_store('store.manage', st) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  delete from public.product_photos where id = p_photo;
end $$;

-- Vrai si le produit a au moins le minimum de photos et une photo d'étiquette.
create or replace function public.product_photos_ok(p_product uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select count(*) >= coalesce((select int_value from public.iam_settings where key = 'product_min_photos'), 3)
    and bool_or(kind = 'label') from public.product_photos where product_id = p_product
$$;

revoke all on function public.product_photo_register(uuid, uuid, public.photo_kind, text, bigint), public.product_photo_remove(uuid),
  public.product_photos_ok(uuid) from public, anon;
grant execute on function public.product_photo_register(uuid, uuid, public.photo_kind, text, bigint), public.product_photo_remove(uuid),
  public.product_photos_ok(uuid) to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('produits', 'produits', true) on conflict (id) do update set public = true;
    execute $p$create policy produits_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'produits' and exists (select 1 from public.product_photos ph join public.products p on p.id = ph.product_id
        where ph.storage_path = name and iam.can_on_store('store.manage', p.store_id)))$p$;
    execute $p$create policy produits_delete on storage.objects for delete to authenticated
      using (bucket_id = 'produits' and exists (select 1 from public.products p
        where p.id::text = split_part(name, '/', 1) and iam.can_on_store('store.manage', p.store_id)))$p$;
  end if;
end $$;
