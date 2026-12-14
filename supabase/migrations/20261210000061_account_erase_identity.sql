-- Suppression de compte (exigence Google Play) : l'effacement existant (migration 15) pseudonymise le profil, mais laissait
-- l'adresse e-mail de connexion dans le service d'authentification. On la neutralise aussi, de sorte que le compte ne
-- puisse plus se reconnecter et que l'adresse ne soit plus conservée. Seul l'utilisateur connecté peut effacer SON compte
-- (auth.uid()), les règles de refus (rôles actifs, organisations possédées) sont inchangées.
-- Conservé pour obligations légales : commandes et factures (adresse effacée, sans donnée de contact), journal d'audit.
create or replace function public.account_erase() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if exists (select 1 from public.role_assignments where user_id = me and revoked_at is null and role <> 'BUYER')
     or exists (select 1 from public.memberships where user_id = me and is_owner and status = 'active') then
    raise exception 'Transférez ou clôturez vos organisations et rôles avant l''effacement' using errcode = '23514'; end if;
  delete from public.buyer_addresses where user_id = me;
  delete from public.cart_items where buyer_id = me;
  delete from public.idempotency_keys where actor_id = me;
  update public.orders set address = jsonb_build_object('erased', true) where buyer_id = me;
  update public.memberships set status = 'revoked', revoked_at = coalesce(revoked_at, now()) where user_id = me and status <> 'revoked';
  update public.profiles set display_name = null, disabled_at = coalesce(disabled_at, now()) where id = me;
  -- Identité de connexion : adresse remplacée par une valeur inutilisable (domaine réservé .invalid), métadonnées vidées.
  update auth.users set email = 'effacé-' || me::text || '@erased.invalid', raw_user_meta_data = '{}'::jsonb where id = me;
  -- Tables propres à Supabase Auth : absentes d'un PostgreSQL nu (tests locaux), donc traitées seulement si elles existent.
  if to_regclass('auth.identities') is not null then execute 'delete from auth.identities where user_id = $1' using me; end if;
  if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using me; end if;
  perform iam.audit('privacy.erased', 'profile', me, 'global', null, null, '{}'::jsonb);
end $$;
revoke all on function public.account_erase() from public, anon, authenticated;
grant execute on function public.account_erase() to authenticated;
