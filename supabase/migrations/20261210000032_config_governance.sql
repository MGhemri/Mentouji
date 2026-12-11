-- Gouvernance des réglages (décision Neo, 11/12) : plus de double validation. L'administrateur (superadmin) et
-- le manager publient directement leurs réglages après aperçu ; tout reste journalisé (auteur, motif) et
-- réversible par une nouvelle version. L'administrateur nomme les managers ; le manager a tous les réglages
-- sauf la création d'un compte manager, et nomme l'équipe (commerciaux, etc.).

-- 1. Droits : le manager (portée globale) reçoit tous les réglages et l'attribution des rôles d'équipe.
insert into public.permissions (key, description) values
  ('role.assign.privileged', 'Attribuer ou retirer les rôles MANAGER et ADMIN (administrateur uniquement)');
insert into public.role_permissions (role, permission) values
  ('ADMIN', 'role.assign.privileged'),
  ('MANAGER', 'config.read'), ('MANAGER', 'config.manage'), ('MANAGER', 'config.publish'),
  ('MANAGER', 'finance.config.prepare'), ('MANAGER', 'finance.config.approve'),
  ('MANAGER', 'billing.manage'), ('MANAGER', 'payment.verify'),
  ('MANAGER', 'logistics.read'), ('MANAGER', 'logistics.configure'),
  ('MANAGER', 'role.assign')
on conflict do nothing;

-- 2. Attribution et retrait de rôles : MANAGER et ADMIN réservés à l'administrateur.
create or replace function public.grant_role(
  p_user uuid, p_role public.app_role, p_scope_type public.scope_type, p_scope_id uuid, p_reason text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare new_id uuid;
begin
  if auth.uid() is null or not iam.can_global('role.assign') then
    raise exception 'Permission role.assign requise' using errcode = '42501';
  end if;
  if p_role in ('MANAGER', 'ADMIN') and not iam.can_global('role.assign.privileged') then
    raise exception 'Seul l''administrateur crée un manager ou un administrateur' using errcode = '42501';
  end if;
  if not iam.can_global('role.assign.privileged') and p_role <> 'COMMERCIAL' then
    raise exception 'Le manager nomme uniquement les rôles d''équipe (commercial)' using errcode = '42501';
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
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  select * into ra from public.role_assignments where id = p_assignment and revoked_at is null for update;
  if ra.id is null then raise exception 'Attribution introuvable ou déjà retirée' using errcode = 'P0002'; end if;
  if not iam.can_global('role.assign.privileged') and ra.role <> 'COMMERCIAL' then
    raise exception 'Le manager retire uniquement les rôles d''équipe (commercial)' using errcode = '42501';
  end if;
  update public.role_assignments set revoked_at = now(), revoked_by = auth.uid() where id = ra.id;
  perform iam.audit('role.revoked', 'role_assignment', ra.id, ra.scope_type, ra.scope_id, p_reason,
    jsonb_build_object('user', ra.user_id, 'role', ra.role));
end $$;

-- 3. Publication directe : brouillon -> actif par la même personne, sans second administrateur.
--    Motif obligatoire, conflit de portée/priorité toujours refusé, journal inchangé.
create or replace function public.config_set_status(
  p_key text, p_version integer, p_to public.config_status, p_reason text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.config_rule_versions;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('config:' || p_key));
  select * into r from public.config_rule_versions where rule_key = p_key and version = p_version for update;
  if r.id is null then raise exception 'Version introuvable' using errcode = 'P0002'; end if;
  if not ((r.status, p_to) in (('draft','validated'), ('draft','active'), ('validated','active'),
                               ('draft','retired'), ('validated','retired'), ('active','retired'))) then
    raise exception 'Transition % -> % interdite', r.status, p_to using errcode = '23514'; end if;
  if p_to = 'validated' and not iam.can_global(iam.config_perm(p_key, 'prepare')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_to in ('active', 'retired') and not iam.can_global(iam.config_perm(p_key, 'approve')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_to = 'active' then
    if exists (select 1 from public.config_rule_versions o
               where o.rule_key = p_key and o.status = 'active' and o.id <> r.id
                 and o.scope = r.scope and o.scope_ref is not distinct from r.scope_ref
                 and o.priority = r.priority
                 and tstzrange(o.valid_from, o.valid_to) && tstzrange(r.valid_from, r.valid_to)) then
      raise exception 'Conflit : une version active de même priorité et portée couvre la période' using errcode = '23505'; end if;
    update public.config_rule_versions set status = 'active', approved_by = auth.uid() where id = r.id;
  else
    update public.config_rule_versions set status = p_to where id = r.id;
  end if;
  perform iam.audit('config.status_changed', 'config_rule', r.id, 'global', null, p_reason,
    jsonb_build_object('rule_key', p_key, 'version', p_version, 'from', r.status, 'to', p_to));
end $$;

-- 4. Aperçu avant publication : contenu de la version, version active concurrente (même portée/priorité,
--    période chevauchante), paramètres qui changent, et si la publication serait refusée pour conflit.
create or replace function public.config_preview(p_key text, p_version integer)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.config_rule_versions; o public.config_rule_versions; changed jsonb;
begin
  if auth.uid() is null or not iam.can_global('config.read') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  select * into r from public.config_rule_versions where rule_key = p_key and version = p_version;
  if r.id is null then raise exception 'Version introuvable' using errcode = 'P0002'; end if;
  select * into o from public.config_rule_versions x
   where x.rule_key = p_key and x.status = 'active' and x.id <> r.id
     and x.scope = r.scope and x.scope_ref is not distinct from r.scope_ref and x.priority = r.priority
     and tstzrange(x.valid_from, x.valid_to) && tstzrange(r.valid_from, r.valid_to)
   order by x.version desc limit 1;
  select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into changed
    from (select k from jsonb_object_keys(r.params || coalesce(o.params, '{}'::jsonb)) k
           where (r.params -> k) is distinct from (o.params -> k)) s;
  return jsonb_build_object(
    'rule_key', p_key, 'version', r.version, 'status', r.status, 'scope', r.scope, 'scope_ref', r.scope_ref,
    'priority', r.priority, 'valid_from', r.valid_from, 'valid_to', r.valid_to, 'params', r.params,
    'replaces', case when o.id is null then null
                     else jsonb_build_object('version', o.version, 'params', o.params) end,
    'changed_params', changed,
    'conflict', o.id is not null);
end $$;

revoke all on function public.config_preview(text, integer) from public, anon;
grant execute on function public.config_preview(text, integer) to authenticated;
