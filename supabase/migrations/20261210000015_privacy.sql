-- E3.3 : données personnelles — export, effacement (pseudonymisation) et rétention configurable.
-- Les durées légales de conservation des commandes/factures sont une décision juridique : tant qu'elle n'est pas prise,
-- les commandes sont conservées avec l'adresse anonymisée (aucune donnée de contact), jamais supprimées.
insert into public.iam_settings (key, int_value) values ('cart_retention_days', 30) on conflict (key) do nothing;

create or replace function public.account_export() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = me),
    'addresses', coalesce((select jsonb_agg(to_jsonb(a) - 'user_id') from public.buyer_addresses a where a.user_id = me), '[]'),
    'cart', coalesce((select jsonb_agg(to_jsonb(c) - 'buyer_id') from public.cart_items c where c.buyer_id = me), '[]'),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) - 'buyer_id' || jsonb_build_object('items',
        (select coalesce(jsonb_agg(to_jsonb(i) - 'order_id'), '[]') from public.order_items i where i.order_id = o.id)))
      from public.orders o where o.buyer_id = me), '[]'),
    'memberships', coalesce((select jsonb_agg(to_jsonb(m) - 'user_id') from public.memberships m where m.user_id = me), '[]'),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('role', r.role, 'scope_type', r.scope_type, 'revoked_at', r.revoked_at))
      from public.role_assignments r where r.user_id = me), '[]')
  ) into out;
  perform iam.audit('privacy.exported', 'profile', me, 'global', null, null, '{}'::jsonb);
  return out;
end $$;

-- Effacement : refusé tant que l'utilisateur détient un rôle actif autre que BUYER (rôle de base) ou possède une organisation (transfert/clôture d'abord).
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

-- Rétention : paniers abandonnés au-delà de la durée configurée (tâche planifiée côté serveur, service_role).
create or replace function public.privacy_purge_expired() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare days integer; n integer;
begin
  select int_value into days from public.iam_settings where key = 'cart_retention_days';
  delete from public.cart_items where updated_at < now() - make_interval(days => coalesce(days, 30));
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.account_export(), public.account_erase(), public.privacy_purge_expired() from public, anon, authenticated;
grant execute on function public.account_export(), public.account_erase() to authenticated;
grant execute on function public.privacy_purge_expired() to service_role;
