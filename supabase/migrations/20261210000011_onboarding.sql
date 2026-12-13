-- E2.1 : candidature d'organisation (vendeur ou professionnel Business) par un utilisateur authentifié (IAM-02).
-- Le demandeur devient propriétaire de la candidature mais ne reçoit AUCUN privilège avant validation du dossier :
-- le rôle d'organisation est attribué automatiquement, une seule fois, à la validation par un valideur habilité.
-- Aucun rôle interne ni type LOGISTICS par cette voie (réservés à l'administration).

alter table public.iam_settings alter column bool_value drop not null;
alter table public.iam_settings add column int_value integer;
alter table public.iam_settings add constraint iam_settings_has_value check (bool_value is not null or int_value is not null);
-- Anti-abus (sécurité, pas une règle commerciale) : nombre maximal de candidatures ouvertes par utilisateur.
insert into public.iam_settings (key, int_value) values ('max_open_applications_per_user', 3);

alter table public.memberships add column is_owner boolean not null default false;

create or replace function public.organization_apply(p_type public.org_type, p_name text, p_territory uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); oid uuid; open_count integer; max_open integer;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if p_type not in ('SELLER', 'BUSINESS') then
    raise exception 'Ce type d''organisation ne peut pas être demandé' using errcode = '42501'; end if;
  if p_name is null or length(btrim(p_name)) < 2 or length(p_name) > 120 then
    raise exception 'Nom invalide' using errcode = '23514'; end if;
  if p_territory is not null and not exists (select 1 from public.territories where id = p_territory) then
    raise exception 'Territoire inconnu' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtext('apply:' || me::text));
  select int_value into max_open from public.iam_settings where key = 'max_open_applications_per_user';
  select count(*) into open_count
  from public.memberships m join public.organizations o on o.id = m.organization_id
  where m.user_id = me and m.is_owner and m.status = 'active'
    and o.status in ('draft', 'submitted', 'under_review');
  if open_count >= coalesce(max_open, 3) then
    raise exception 'Trop de candidatures ouvertes' using errcode = '23514'; end if;
  insert into public.organizations (type, name, territory_id, status) values (p_type, btrim(p_name), p_territory, 'draft')
  returning id into oid;
  insert into public.memberships (user_id, organization_id, status, is_owner) values (me, oid, 'active', true);
  perform iam.audit('organization.applied', 'organization', oid, 'organization', oid, null,
    jsonb_build_object('type', p_type));
  return oid;
end $$;

-- Le propriétaire d'une candidature (sans rôle tant que le dossier n'est pas validé) peut seulement la soumettre / la re-soumettre.
create or replace function iam.is_org_owner(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.memberships m
                 where m.organization_id = p_org and m.user_id = auth.uid() and m.is_owner and m.status = 'active');
$$;
revoke all on function iam.is_org_owner(uuid) from public, anon, authenticated;
grant execute on function iam.is_org_owner(uuid) to authenticated;

-- Validation : attribution automatique du rôle d'organisation au(x) propriétaire(s) actif(s), une seule fois.
create or replace function public.set_organization_status(
  p_org uuid, p_status public.dossier_status, p_reason text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare old_status public.dossier_status; tr public.dossier_transitions; kind public.org_type; r public.app_role; m record;
begin
  select status, type into old_status, kind from public.organizations where id = p_org for update;
  if old_status is null then raise exception 'Organisation introuvable' using errcode = 'P0002'; end if;
  select * into tr from public.dossier_transitions where from_status = old_status and to_status = p_status;
  if tr.from_status is null then
    raise exception 'Transition interdite : % -> %', old_status, p_status using errcode = '23514';
  end if;
  if not (iam.can_on_org(tr.permission, p_org)
          or (p_status = 'submitted' and old_status in ('draft', 'rejected') and iam.is_org_owner(p_org))) then
    raise exception '% requis pour % -> %', tr.permission, old_status, p_status using errcode = '42501';
  end if;
  if tr.reason_required and (p_reason is null or length(btrim(p_reason)) = 0) then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  update public.organizations set status = p_status where id = p_org and status = old_status;
  perform iam.audit('organization.status_changed', 'organization', p_org, 'organization', p_org, p_reason,
    jsonb_build_object('from', old_status, 'to', p_status));
  if p_status = 'validated' then
    r := case kind when 'SELLER' then 'SELLER' when 'BUSINESS' then 'BUSINESS_BUYER' when 'LOGISTICS' then 'LOGISTICS_OPERATOR' end;
    for m in select user_id from public.memberships
             where organization_id = p_org and is_owner and status = 'active'
               and not exists (select 1 from public.role_assignments ra
                               where ra.user_id = memberships.user_id and ra.role = r and ra.scope_type = 'organization'
                                 and ra.scope_id = p_org and ra.revoked_at is null)
    loop
      insert into public.role_assignments (user_id, role, scope_type, scope_id, granted_by)
      values (m.user_id, r, 'organization', p_org, auth.uid());
      perform iam.audit('role.granted', 'role_assignment', null, 'organization', p_org, 'dossier validé',
        jsonb_build_object('user', m.user_id, 'role', r, 'auto', true));
    end loop;
  end if;
end $$;

revoke all on function public.organization_apply(public.org_type, text, uuid) from public, anon;
grant execute on function public.organization_apply(public.org_type, text, uuid) to authenticated;
