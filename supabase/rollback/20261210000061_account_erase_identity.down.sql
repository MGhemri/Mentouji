-- Revient à la définition de la migration 20261210000015 (sans neutralisation de l'identité de connexion).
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
  perform iam.audit('privacy.erased', 'profile', me, 'global', null, null, '{}'::jsonb);
end $$;
revoke all on function public.account_erase() from public, anon, authenticated;
grant execute on function public.account_erase() to authenticated;
