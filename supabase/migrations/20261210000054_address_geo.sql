-- Adresses rattachées au référentiel géographique (issue #13, point 05).
-- 1. Libellé de la wilaya 58 tranché par Neo (13/12) : « El Meniaa » ; les adresses déjà saisies suivent. Le libellé arabe de la 38 reste « تيسمسيلت ».
-- 2. `commune_id` : commune choisie dans le référentiel (nul pour les adresses existantes, qui restent valables : compatibilité).
-- 3. `address_save` : wilaya (code) et commune validées par le serveur ; la commune doit appartenir à la wilaya et est obligatoire dès que la wilaya
--    a des communes dans le référentiel ; `wilaya` et `city` sont renseignées à partir du référentiel (le barème de livraison s'y réfère).
-- 4. `address_upsert` (ancienne saisie libre, conservée pour les clients existants) refuse désormais une wilaya inconnue et normalise son libellé.
update public.wilayas set name_fr = 'El Meniaa' where code = '58';
update public.buyer_addresses set wilaya = 'El Meniaa' where wilaya = 'El Menia';
alter table public.buyer_addresses add column commune_id uuid references public.communes (id);

create or replace function public.address_save(p_label text, p_recipient text, p_line1 text, p_wilaya text, p_commune uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.wilayas; c public.communes; aid uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into w from public.wilayas where code = btrim(p_wilaya);
  if w.code is null then raise exception 'Wilaya inconnue' using errcode = '23514'; end if;
  if p_commune is not null then
    select * into c from public.communes where id = p_commune;
    if c.id is null or c.wilaya_code <> w.code then raise exception 'Commune inconnue dans cette wilaya' using errcode = '23514'; end if;
  elsif exists (select 1 from public.communes where wilaya_code = w.code) then
    raise exception 'Commune obligatoire' using errcode = '23514';
  end if;
  if (select count(*) from public.buyer_addresses where user_id = auth.uid()) >= 20 then
    raise exception 'Nombre maximal d''adresses atteint' using errcode = '23514'; end if;
  insert into public.buyer_addresses (user_id, label, recipient, line1, city, wilaya, commune_id)
  values (auth.uid(), p_label, p_recipient, p_line1, coalesce(c.name_fr, w.name_fr), w.name_fr, c.id) returning id into aid;
  return aid;
end $$;

create or replace function public.address_upsert(p_label text, p_recipient text, p_line1 text, p_city text, p_wilaya text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare aid uuid; w public.wilayas;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into w from public.wilayas where code = btrim(p_wilaya) or lower(name_fr) = lower(btrim(p_wilaya)) limit 1;
  if w.code is null then raise exception 'Wilaya inconnue' using errcode = '23514'; end if;
  if (select count(*) from public.buyer_addresses where user_id = auth.uid()) >= 20 then
    raise exception 'Nombre maximal d''adresses atteint' using errcode = '23514'; end if;
  insert into public.buyer_addresses (user_id, label, recipient, line1, city, wilaya)
  values (auth.uid(), p_label, p_recipient, p_line1, p_city, w.name_fr) returning id into aid;
  return aid;
end $$;
revoke all on function public.address_save(text, text, text, text, uuid) from public, anon;
grant execute on function public.address_save(text, text, text, text, uuid) to authenticated;
