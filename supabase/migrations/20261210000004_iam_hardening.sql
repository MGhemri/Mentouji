-- Durcissement suite à la revue de supervision (E1) :
--  * visibilité et droits opérationnels selon le statut de l'organisation;
--  * transitions de dossier explicites, atomiques (verrou de ligne);
--  * affectation explicite des commerciaux aux dossiers (défaut restrictif);
--  * motifs obligatoires sur les retraits; bootstrap du premier administrateur.

-- 1. Nouvelle permission d'affectation (manager, admin).
insert into public.permissions (key, description) values
  ('dossier.assign', 'Affecter un dossier à un commercial');
insert into public.role_permissions (role, permission) values
  ('MANAGER', 'dossier.assign'), ('ADMIN', 'dossier.assign');

-- 2. Affectations explicites commercial -> organisation (cahier des charges OPS-02).
create table public.dossier_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  assigned_by uuid references public.profiles (id),
  assigned_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index dossier_assignments_active_uniq
  on public.dossier_assignments (organization_id, user_id) where revoked_at is null;
alter table public.dossier_assignments enable row level security;

-- 3. Transitions de dossier en données.
create table public.dossier_transitions (
  from_status public.dossier_status not null,
  to_status public.dossier_status not null,
  permission text not null references public.permissions (key),
  reason_required boolean not null default false,
  primary key (from_status, to_status)
);
insert into public.dossier_transitions (from_status, to_status, permission, reason_required) values
  ('draft', 'submitted', 'org.members.manage', false),
  ('rejected', 'submitted', 'org.members.manage', false),
  ('submitted', 'under_review', 'dossier.prepare', false),
  ('submitted', 'rejected', 'dossier.validate', true),
  ('under_review', 'validated', 'dossier.validate', true),
  ('under_review', 'rejected', 'dossier.validate', true),
  ('validated', 'suspended', 'dossier.validate', true),
  ('suspended', 'validated', 'dossier.validate', true);
alter table public.dossier_transitions enable row level security;

-- 4. Aides d'état d'organisation.
create or replace function iam.org_validated(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.organizations o where o.id = p_org and o.status = 'validated');
$$;
-- Exploitation courante d'une boutique : jamais pour une organisation suspendue ou refusée.
create or replace function iam.org_operable(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.organizations o where o.id = p_org
                 and o.status in ('draft', 'submitted', 'under_review', 'validated'));
$$;
revoke all on function iam.org_validated(uuid), iam.org_operable(uuid) from public, anon, authenticated;
grant execute on function iam.org_validated(uuid) to anon, authenticated;
grant execute on function iam.org_operable(uuid) to authenticated;

-- 5. can_on_org : un COMMERCIAL n'a accès qu'aux dossiers qui lui sont affectés (quelle que soit sa portée).
create or replace function iam.can_on_org(p_permission text, p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from iam.effective_assignments() ea
    join public.role_permissions rp on rp.role = ea.role and rp.permission = p_permission
    where (
      ea.scope_type = 'global'
      or (ea.scope_type = 'organization' and ea.scope_id = p_org)
      or (ea.scope_type = 'territory' and ea.scope_id = (select o.territory_id from public.organizations o where o.id = p_org))
    )
    and (
      ea.role <> 'COMMERCIAL'
      or exists (select 1 from public.dossier_assignments da
                 where da.organization_id = p_org and da.user_id = auth.uid() and da.revoked_at is null)
    )
  );
$$;

-- 5b. Un compte désactivé perd aussi les lectures « par appartenance » (trouvé par test HTTP).
drop policy organizations_select on public.organizations;
create policy organizations_select on public.organizations for select to authenticated
  using (
    iam.can_on_org('org.read', id)
    or (iam.current_user_active() and exists (
      select 1 from public.memberships m
      where m.organization_id = organizations.id and m.user_id = auth.uid() and m.status = 'active'))
  );
drop policy memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated
  using ((user_id = auth.uid() and iam.current_user_active()) or iam.can_on_org('org.members.manage', organization_id));

-- 6. Boutiques : publication seulement si l'organisation est validée; gestion seulement si opérable.
drop policy stores_public_active on public.stores;
create policy stores_public_active on public.stores for select to anon, authenticated
  using (status = 'active' and iam.org_validated(organization_id));

drop policy stores_insert on public.stores;
create policy stores_insert on public.stores for insert to authenticated
  with check (iam.can_on_org('store.manage', organization_id) and iam.org_operable(organization_id));

drop policy stores_update on public.stores;
create policy stores_update on public.stores for update to authenticated
  using (
    (iam.can_on_store('store.manage', id) and iam.org_operable(organization_id))
    or iam.can_on_store('store.moderate', id)
  )
  with check (
    (iam.can_on_store('store.manage', id) and iam.org_operable(organization_id))
    or iam.can_on_store('store.moderate', id)
  );

-- 6b. Lecture par périmètre sur les colonnes de la ligne elle-même : un INSERT ... RETURNING ne « voit » pas
-- sa propre ligne depuis une fonction qui relit la table (trouvé sur la vraie pile Supabase).
drop policy stores_select_scope on public.stores;
create policy stores_select_scope on public.stores for select to authenticated
  using (iam.can_on_org('store.read', organization_id) or iam.can_on_store('store.read', id));

-- 7. RPC de statut : transitions explicites + verrou de ligne (atomique).
create or replace function public.set_organization_status(
  p_org uuid, p_status public.dossier_status, p_reason text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare old_status public.dossier_status; tr public.dossier_transitions;
begin
  select status into old_status from public.organizations where id = p_org for update;
  if old_status is null then raise exception 'Organisation introuvable' using errcode = 'P0002'; end if;
  select * into tr from public.dossier_transitions where from_status = old_status and to_status = p_status;
  if tr.from_status is null then
    raise exception 'Transition interdite : % -> %', old_status, p_status using errcode = '23514';
  end if;
  if not iam.can_on_org(tr.permission, p_org) then
    raise exception '% requis pour % -> %', tr.permission, old_status, p_status using errcode = '42501';
  end if;
  if tr.reason_required and (p_reason is null or length(btrim(p_reason)) = 0) then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  update public.organizations set status = p_status where id = p_org and status = old_status;
  perform iam.audit('organization.status_changed', 'organization', p_org, 'organization', p_org, p_reason,
    jsonb_build_object('from', old_status, 'to', p_status));
end $$;

-- 8. Motifs obligatoires sur les retraits.
create or replace function public.revoke_role(p_assignment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare ra public.role_assignments;
begin
  if auth.uid() is null or not iam.can_global('role.assign') then
    raise exception 'Permission role.assign requise' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  update public.role_assignments set revoked_at = now(), revoked_by = auth.uid()
  where id = p_assignment and revoked_at is null returning * into ra;
  if ra.id is null then raise exception 'Attribution introuvable ou déjà retirée' using errcode = 'P0002'; end if;
  perform iam.audit('role.revoked', 'role_assignment', ra.id, ra.scope_type, ra.scope_id, p_reason,
    jsonb_build_object('user', ra.user_id, 'role', ra.role));
end $$;

create or replace function public.revoke_membership(p_org uuid, p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_on_org('org.members.manage', p_org) then
    raise exception 'org.members.manage requis' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  update public.memberships set status = 'revoked', revoked_at = now()
  where organization_id = p_org and user_id = p_user and status <> 'revoked';
  if not found then raise exception 'Appartenance introuvable' using errcode = 'P0002'; end if;
  perform iam.audit('membership.revoked', 'membership', null, 'organization', p_org, p_reason,
    jsonb_build_object('user', p_user));
end $$;

-- 9. Affectation d'un dossier à un commercial (manager/admin dans son périmètre).
create or replace function public.assign_organization(p_org uuid, p_user uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare new_id uuid; org_territory uuid;
begin
  if not iam.can_on_org('dossier.assign', p_org) then
    raise exception 'dossier.assign requis' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  select territory_id into org_territory from public.organizations where id = p_org;
  -- Le destinataire doit être un commercial dont la portée couvre le territoire du dossier.
  if not exists (
    select 1 from public.role_assignments ra
    where ra.user_id = p_user and ra.role = 'COMMERCIAL' and ra.revoked_at is null
      and (ra.scope_type = 'global' or (ra.scope_type = 'territory' and ra.scope_id = org_territory))
  ) then
    raise exception 'Le destinataire n''est pas un commercial de ce territoire' using errcode = '23514';
  end if;
  insert into public.dossier_assignments (organization_id, user_id, assigned_by)
  values (p_org, p_user, auth.uid()) returning id into new_id;
  perform iam.audit('dossier.assigned', 'organization', p_org, 'organization', p_org, p_reason,
    jsonb_build_object('user', p_user));
  return new_id;
end $$;

create or replace function public.unassign_organization(p_org uuid, p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_on_org('dossier.assign', p_org) then
    raise exception 'dossier.assign requis' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  update public.dossier_assignments set revoked_at = now()
  where organization_id = p_org and user_id = p_user and revoked_at is null;
  if not found then raise exception 'Affectation introuvable' using errcode = 'P0002'; end if;
  perform iam.audit('dossier.unassigned', 'organization', p_org, 'organization', p_org, p_reason,
    jsonb_build_object('user', p_user));
end $$;

revoke all on function public.assign_organization(uuid, uuid, text) from public, anon;
revoke all on function public.unassign_organization(uuid, uuid, text) from public, anon;
grant execute on function public.assign_organization(uuid, uuid, text) to authenticated;
grant execute on function public.unassign_organization(uuid, uuid, text) to authenticated;

-- Lecture : sa propre affectation, ou gestion des affectations dans le périmètre.
grant select on public.dossier_assignments, public.dossier_transitions to authenticated;
create policy dossier_assignments_select on public.dossier_assignments for select to authenticated
  using ((user_id = auth.uid() and iam.current_user_active()) or iam.can_on_org('dossier.assign', organization_id));
create policy dossier_transitions_read on public.dossier_transitions for select to authenticated using (true);

-- 10. Bootstrap du premier administrateur : opération d'exploitation, hors API.
-- Non exécutable par anon/authenticated/service via PostgREST (aucun octroi). À lancer par le
-- propriétaire de la base (psql / console SQL) pour un compte déjà créé via Auth, une seule fois.
create or replace function iam.bootstrap_first_admin(p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare ra_id uuid;
begin
  if exists (select 1 from public.role_assignments where role = 'ADMIN' and revoked_at is null) then
    raise exception 'Un administrateur actif existe déjà : utiliser grant_role' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and disabled_at is null) then
    raise exception 'Profil actif introuvable' using errcode = 'P0002';
  end if;
  insert into public.role_assignments (user_id, role, scope_type, scope_id, granted_by)
  values (p_user, 'ADMIN', 'global', null, null) returning id into ra_id;
  insert into public.audit_events (actor_id, action, target_type, target_id, scope_type, reason, details)
  values (null, 'role.bootstrap_admin', 'role_assignment', ra_id, 'global',
          'bootstrap du premier administrateur (opération d''exploitation)', jsonb_build_object('user', p_user));
end $$;
revoke all on function iam.bootstrap_first_admin(uuid) from public, anon, authenticated;
