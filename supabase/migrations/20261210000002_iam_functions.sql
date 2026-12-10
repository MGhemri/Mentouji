-- Fonctions d'autorisation et garde-fous. Défaut : refus.

-- Un compte actif existe-t-il pour l'appelant ?
create or replace function iam.current_user_active() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.disabled_at is null);
$$;

create or replace function iam.is_internal(r public.app_role) returns boolean
language sql immutable as $$ select r in ('COMMERCIAL', 'MANAGER', 'ADMIN'); $$;

-- Attributions réellement effectives pour l'appelant, évaluées à chaque requête
-- (le retrait d'un droit prend effet immédiatement, sans attendre l'expiration du jeton).
create or replace function iam.effective_assignments()
returns table (role public.app_role, scope_type public.scope_type, scope_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select ra.role, ra.scope_type, ra.scope_id
  from public.role_assignments ra
  where ra.user_id = auth.uid()
    and ra.revoked_at is null
    and iam.current_user_active()
    -- MFA obligatoire pour les rôles internes (réglable uniquement en base).
    and (
      not iam.is_internal(ra.role)
      or not coalesce((select s.bool_value from public.iam_settings s where s.key = 'mfa_required_for_internal'), true)
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    )
    -- Rôle rattaché à une organisation : l'appartenance doit rester active.
    and (
      ra.scope_type <> 'organization'
      or exists (
        select 1 from public.memberships m
        where m.user_id = ra.user_id and m.organization_id = ra.scope_id and m.status = 'active'
      )
    );
$$;

create or replace function iam.can_on_org(p_permission text, p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from iam.effective_assignments() ea
    join public.role_permissions rp on rp.role = ea.role and rp.permission = p_permission
    where ea.scope_type = 'global'
       or (ea.scope_type = 'organization' and ea.scope_id = p_org)
       or (ea.scope_type = 'territory' and ea.scope_id = (select o.territory_id from public.organizations o where o.id = p_org))
  );
$$;

create or replace function iam.can_on_store(p_permission text, p_store uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select iam.can_on_org(p_permission, s.organization_id)
        or exists (
          select 1 from iam.effective_assignments() ea
          join public.role_permissions rp on rp.role = ea.role and rp.permission = p_permission
          where ea.scope_type = 'store' and ea.scope_id = s.id)
    from public.stores s where s.id = p_store
  ), false);
$$;

create or replace function iam.can_global(p_permission text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from iam.effective_assignments() ea
    join public.role_permissions rp on rp.role = ea.role and rp.permission = p_permission
    where ea.scope_type = 'global'
  );
$$;

-- Vérification générique (type + id de périmètre).
create or replace function iam.can(p_permission text, p_scope_type public.scope_type, p_scope_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select case p_scope_type
    when 'global' then iam.can_global(p_permission)
    when 'organization' then iam.can_on_org(p_permission, p_scope_id)
    when 'store' then iam.can_on_store(p_permission, p_scope_id)
    when 'territory' then iam.can_global(p_permission) or exists (
      select 1 from iam.effective_assignments() ea
      join public.role_permissions rp on rp.role = ea.role and rp.permission = p_permission
      where ea.scope_type = 'territory' and ea.scope_id = p_scope_id)
    else false end;
$$;

create or replace function iam.audit(
  p_action text, p_target_type text, p_target_id uuid,
  p_scope_type public.scope_type, p_scope_id uuid, p_reason text, p_details jsonb default '{}'::jsonb
) returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.audit_events (actor_id, action, target_type, target_id, scope_type, scope_id, reason, details)
  values (auth.uid(), p_action, p_target_type, p_target_id, p_scope_type, p_scope_id, p_reason, p_details);
$$;

-- Cohérence rôle / portée, quelle que soit l'origine de l'écriture.
create or replace function iam.validate_role_assignment() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare org_kind public.org_type;
begin
  if new.role in ('BUYER', 'ADMIN') and new.scope_type <> 'global' then
    raise exception 'Le rôle % est global uniquement', new.role using errcode = '23514';
  end if;
  if new.role in ('SELLER', 'BUSINESS_BUYER') then
    if new.scope_type <> 'organization' then
      raise exception 'Le rôle % exige une portée organisation', new.role using errcode = '23514';
    end if;
    select o.type into org_kind from public.organizations o where o.id = new.scope_id;
    if org_kind is null
       or (new.role = 'SELLER' and org_kind <> 'SELLER')
       or (new.role = 'BUSINESS_BUYER' and org_kind <> 'BUSINESS') then
      raise exception 'Type d''organisation incompatible avec le rôle %', new.role using errcode = '23514';
    end if;
  end if;
  if new.role in ('COMMERCIAL', 'MANAGER') and new.scope_type not in ('global', 'territory') then
    raise exception 'Le rôle % exige une portée territoire ou globale', new.role using errcode = '23514';
  end if;
  return new;
end $$;
create trigger role_assignment_valid before insert on public.role_assignments
  for each row execute function iam.validate_role_assignment();

-- Inscription publique : profil + rôle BUYER uniquement. Les métadonnées fournies par
-- l'utilisateur ne peuvent JAMAIS donner un rôle (aucun rôle interne via inscription publique).
create or replace function iam.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(left(new.raw_user_meta_data ->> 'display_name', 120), ''));
  insert into public.role_assignments (user_id, role) values (new.id, 'BUYER');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function iam.handle_new_user();

-- Boutiques : garde-fous de publication (un vendeur non validé ne publie pas) et audit.
create or replace function iam.guard_store() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare org_status public.dossier_status;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'submitted') and not iam.can_on_org('store.moderate', new.organization_id) then
      raise exception 'Statut initial interdit : %', new.status using errcode = '42501';
    end if;
  else
    if new.organization_id <> old.organization_id then
      raise exception 'Une boutique ne change pas d''organisation' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      if new.status in ('active', 'rejected') and not iam.can_on_store('store.moderate', new.id) then
        raise exception 'Modération requise pour passer en %', new.status using errcode = '42501';
      end if;
      if old.status in ('active', 'rejected') and not iam.can_on_store('store.moderate', new.id) then
        raise exception 'Modération requise pour modifier une boutique %', old.status using errcode = '42501';
      end if;
    end if;
  end if;
  if new.status = 'active' then
    select o.status into org_status from public.organizations o where o.id = new.organization_id;
    if org_status is distinct from 'validated' then
      raise exception 'Organisation non validée : publication impossible' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform iam.audit('store.status_changed', 'store', new.id, 'organization', new.organization_id, null,
      jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return new;
end $$;
create trigger store_guard before insert or update on public.stores
  for each row execute function iam.guard_store();
