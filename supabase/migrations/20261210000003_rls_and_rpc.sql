-- Default deny : aucun droit implicite, puis octrois minimaux + RLS.
revoke all on schema public from public;
grant usage on schema public to anon, authenticated;
grant usage on schema iam to anon, authenticated;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema iam from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
alter default privileges in schema iam revoke all on functions from public, anon, authenticated;

-- Seules fonctions appelables par les politiques RLS.
grant execute on function iam.can(text, public.scope_type, uuid) to authenticated;
grant execute on function iam.can_on_org(text, uuid) to authenticated;
grant execute on function iam.can_on_store(text, uuid) to authenticated;
grant execute on function iam.can_global(text) to authenticated;
grant execute on function iam.current_user_active() to authenticated;

alter table public.profiles enable row level security;
alter table public.territories enable row level security;
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.stores enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.role_assignments enable row level security;
alter table public.audit_events enable row level security;
alter table public.iam_settings enable row level security;
-- iam_settings : aucune politique, aucun octroi => invisible aux clients.

-- Profils : le sien (ou global role.assign), modifiable uniquement sur nom et langue.
grant select on public.profiles to authenticated;
grant update (display_name, locale) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or iam.can_global('role.assign'));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid() and disabled_at is null) with check (id = auth.uid());

-- Référentiels de lecture.
grant select on public.territories, public.permissions, public.role_permissions to authenticated;
create policy territories_read on public.territories for select to authenticated using (true);
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);

-- Organisations : lecture dans le périmètre; écriture uniquement par fonctions dédiées.
grant select on public.organizations to authenticated;
create policy organizations_select on public.organizations for select to authenticated
  using (
    iam.can_on_org('org.read', id)
    or exists (select 1 from public.memberships m
               where m.organization_id = organizations.id and m.user_id = auth.uid() and m.status = 'active')
  );

-- Appartenances : les siennes, ou gestion du périmètre.
grant select on public.memberships to authenticated;
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or iam.can_on_org('org.members.manage', organization_id));

-- Boutiques : catalogue public pour les boutiques actives; reste dans le périmètre.
grant select on public.stores to anon, authenticated;
grant insert (organization_id, name, status), update (name, status) on public.stores to authenticated;
create policy stores_public_active on public.stores for select to anon, authenticated
  using (status = 'active');
create policy stores_select_scope on public.stores for select to authenticated
  using (iam.can_on_store('store.read', id));
create policy stores_insert on public.stores for insert to authenticated
  with check (iam.can_on_org('store.manage', organization_id));
create policy stores_update on public.stores for update to authenticated
  using (iam.can_on_store('store.manage', id) or iam.can_on_store('store.moderate', id))
  with check (iam.can_on_store('store.manage', id) or iam.can_on_store('store.moderate', id));

-- Attributions de rôles : lecture seule (les siennes, ou role.assign). Écriture : RPC uniquement.
grant select on public.role_assignments to authenticated;
create policy role_assignments_select on public.role_assignments for select to authenticated
  using (user_id = auth.uid() or iam.can_global('role.assign'));

-- Audit : lecture dans le périmètre, aucune écriture directe.
grant select on public.audit_events to authenticated;
create policy audit_select on public.audit_events for select to authenticated
  using (iam.can('audit.read', scope_type, scope_id));

-- RPC : attribution de rôle (pas d'auto-escalade).
create or replace function public.grant_role(
  p_user uuid, p_role public.app_role, p_scope_type public.scope_type, p_scope_id uuid, p_reason text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare new_id uuid;
begin
  if auth.uid() is null or not iam.can_global('role.assign') then
    raise exception 'Permission role.assign requise' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'Auto-attribution de rôle interdite' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  if p_scope_type = 'organization' and not exists (
      select 1 from public.memberships m
      where m.user_id = p_user and m.organization_id = p_scope_id and m.status = 'active') then
    raise exception 'Appartenance active requise pour un rôle d''organisation' using errcode = '23514';
  end if;
  insert into public.role_assignments (user_id, role, scope_type, scope_id, granted_by)
  values (p_user, p_role, p_scope_type, p_scope_id, auth.uid()) returning id into new_id;
  perform iam.audit('role.granted', 'role_assignment', new_id, p_scope_type, p_scope_id, p_reason,
    jsonb_build_object('user', p_user, 'role', p_role));
  return new_id;
end $$;

create or replace function public.revoke_role(p_assignment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare ra public.role_assignments;
begin
  if auth.uid() is null or not iam.can_global('role.assign') then
    raise exception 'Permission role.assign requise' using errcode = '42501';
  end if;
  update public.role_assignments set revoked_at = now(), revoked_by = auth.uid()
  where id = p_assignment and revoked_at is null returning * into ra;
  if ra.id is null then raise exception 'Attribution introuvable ou déjà retirée' using errcode = 'P0002'; end if;
  perform iam.audit('role.revoked', 'role_assignment', ra.id, ra.scope_type, ra.scope_id, p_reason,
    jsonb_build_object('user', ra.user_id, 'role', ra.role));
end $$;

-- RPC : changement d'état d'un dossier d'organisation.
create or replace function public.set_organization_status(
  p_org uuid, p_status public.dossier_status, p_reason text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare old_status public.dossier_status;
begin
  select status into old_status from public.organizations where id = p_org;
  if old_status is null then raise exception 'Organisation introuvable' using errcode = 'P0002'; end if;
  if p_status = 'draft' then
    raise exception 'Retour à brouillon interdit' using errcode = '23514';
  elsif p_status = 'submitted' then
    if not iam.can_on_org('org.members.manage', p_org) then
      raise exception 'Soumission réservée à l''organisation' using errcode = '42501'; end if;
  elsif p_status = 'under_review' then
    if not iam.can_on_org('dossier.prepare', p_org) then
      raise exception 'dossier.prepare requis' using errcode = '42501'; end if;
  else -- validated / rejected / suspended
    if not iam.can_on_org('dossier.validate', p_org) then
      raise exception 'dossier.validate requis' using errcode = '42501'; end if;
    if p_reason is null or length(btrim(p_reason)) = 0 then
      raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  end if;
  update public.organizations set status = p_status where id = p_org;
  perform iam.audit('organization.status_changed', 'organization', p_org, 'organization', p_org, p_reason,
    jsonb_build_object('from', old_status, 'to', p_status));
end $$;

-- RPC : retrait d'une appartenance (effet immédiat sur les rôles d'organisation).
create or replace function public.revoke_membership(p_org uuid, p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_on_org('org.members.manage', p_org) then
    raise exception 'org.members.manage requis' using errcode = '42501';
  end if;
  update public.memberships set status = 'revoked', revoked_at = now()
  where organization_id = p_org and user_id = p_user and status <> 'revoked';
  if not found then raise exception 'Appartenance introuvable' using errcode = 'P0002'; end if;
  perform iam.audit('membership.revoked', 'membership', null, 'organization', p_org, p_reason,
    jsonb_build_object('user', p_user));
end $$;

revoke all on function public.grant_role(uuid, public.app_role, public.scope_type, uuid, text) from public, anon;
revoke all on function public.revoke_role(uuid, text) from public, anon;
revoke all on function public.set_organization_status(uuid, public.dossier_status, text) from public, anon;
revoke all on function public.revoke_membership(uuid, uuid, text) from public, anon;
grant execute on function public.grant_role(uuid, public.app_role, public.scope_type, uuid, text) to authenticated;
grant execute on function public.revoke_role(uuid, text) to authenticated;
grant execute on function public.set_organization_status(uuid, public.dossier_status, text) to authenticated;
grant execute on function public.revoke_membership(uuid, uuid, text) to authenticated;
