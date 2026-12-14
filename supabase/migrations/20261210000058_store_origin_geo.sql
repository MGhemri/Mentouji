-- Issue #13 : l'origine de la boutique (wilaya, commune) doit désormais venir du référentiel. Le profil garde le nom
-- français officiel en texte (compatible avec l'existant). Contrôle déclenché seulement lorsque ces champs CHANGENT :
-- un profil ancien hors référentiel n'est pas bloqué pour une autre modification, et rien n'est réécrit silencieusement.
create or replace function iam.store_profile_origin_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare w text;
begin
  if tg_op = 'UPDATE' and new.wilaya is not distinct from old.wilaya and new.commune is not distinct from old.commune then
    return new;
  end if;
  if new.wilaya is not null then
    select code into w from public.wilayas where name_fr = new.wilaya;
    if w is null then raise exception 'Wilaya inconnue du référentiel' using errcode = '23514'; end if;
  end if;
  if new.commune is not null then
    if new.wilaya is null then raise exception 'Commune sans wilaya' using errcode = '23514'; end if;
    if not exists (select 1 from public.communes c where c.wilaya_code = w and c.name_fr = new.commune) then
      raise exception 'Commune inconnue pour cette wilaya' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
revoke all on function iam.store_profile_origin_check() from public, anon, authenticated;
create trigger store_profiles_origin_check before insert or update on public.store_profiles
  for each row execute function iam.store_profile_origin_check();
