-- Fondations Mentouji Logistics (docs/LOGISTIQUE.md, ARCHITECTURE.md « Domaine logistique commun »).
-- Aucun tarif, partenaire ni zone réels : les couvertures et coûts sont des règles de configuration versionnées
-- (clés `logistics.*`) créées par l'administration. Activation conditionnée aux drapeaux `logistics.*`.

-- 1. Cohérence rôle / organisation : LOGISTICS_OPERATOR exige une organisation de type LOGISTICS.
create or replace function iam.validate_role_assignment() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare org_kind public.org_type;
begin
  if new.role in ('BUYER', 'ADMIN') and new.scope_type <> 'global' then
    raise exception 'Le rôle % est global uniquement', new.role using errcode = '23514';
  end if;
  if new.role in ('SELLER', 'BUSINESS_BUYER', 'LOGISTICS_OPERATOR') then
    if new.scope_type <> 'organization' then
      raise exception 'Le rôle % exige une portée organisation', new.role using errcode = '23514';
    end if;
    select o.type into org_kind from public.organizations o where o.id = new.scope_id;
    if org_kind is null
       or (new.role = 'SELLER' and org_kind <> 'SELLER')
       or (new.role = 'BUSINESS_BUYER' and org_kind <> 'BUSINESS')
       or (new.role = 'LOGISTICS_OPERATOR' and org_kind <> 'LOGISTICS') then
      raise exception 'Type d''organisation incompatible avec le rôle %', new.role using errcode = '23514';
    end if;
  end if;
  if new.role in ('COMMERCIAL', 'MANAGER') and new.scope_type not in ('global', 'territory') then
    raise exception 'Le rôle % exige une portée territoire ou globale', new.role using errcode = '23514';
  end if;
  return new;
end $$;

-- 2. Permissions.
insert into public.permissions (key, description) values
  ('logistics.read', 'Lire hubs et prestataires logistiques dans le périmètre'),
  ('logistics.operate', 'Opérer dans son organisation logistique (réception, preuves, incidents)'),
  ('logistics.configure', 'Gérer prestataires et hubs (configuration logistique)');
insert into public.role_permissions (role, permission) values
  ('LOGISTICS_OPERATOR', 'org.read'), ('LOGISTICS_OPERATOR', 'org.members.manage'),
  ('LOGISTICS_OPERATOR', 'logistics.read'), ('LOGISTICS_OPERATOR', 'logistics.operate'),
  ('MANAGER', 'logistics.read'),
  ('ADMIN', 'logistics.read'), ('ADMIN', 'logistics.configure');

-- 3. Prestataires et hubs (un prestataire = une organisation LOGISTICS validée).
create type public.logistics_status as enum ('draft', 'active', 'suspended');
create table public.logistics_providers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id),
  name text not null check (length(btrim(name)) > 0),
  status public.logistics_status not null default 'draft',
  created_at timestamptz not null default now()
);
create table public.hubs (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.logistics_providers (id),
  name text not null check (length(btrim(name)) > 0),
  territory_id uuid references public.territories (id),
  status public.logistics_status not null default 'draft',
  created_at timestamptz not null default now()
);
create or replace function iam.provider_org_is_logistics() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.organizations o where o.id = new.organization_id and o.type = 'LOGISTICS') then
    raise exception 'Le prestataire doit être une organisation de type LOGISTICS' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger provider_org_check before insert or update of organization_id on public.logistics_providers
  for each row execute function iam.provider_org_is_logistics();

alter table public.logistics_providers enable row level security;
alter table public.hubs enable row level security;
create policy providers_select on public.logistics_providers for select to authenticated
  using (iam.can_on_org('logistics.read', organization_id));
create policy hubs_select on public.hubs for select to authenticated
  using (exists (select 1 from public.logistics_providers p
                 where p.id = hubs.provider_id and iam.can_on_org('logistics.read', p.organization_id)));
grant select on public.logistics_providers, public.hubs to authenticated;

-- Écriture par RPC uniquement (permission logistics.configure, audit, motif).
create or replace function public.logistics_upsert_provider(p_org uuid, p_name text, p_status public.logistics_status, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid;
begin
  if auth.uid() is null or not iam.can_global('logistics.configure') then
    raise exception 'logistics.configure requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if p_status = 'active' and not iam.org_validated(p_org) then
    raise exception 'Organisation non validée' using errcode = '23514'; end if;
  insert into public.logistics_providers (organization_id, name, status) values (p_org, p_name, p_status)
  on conflict (organization_id) do update set name = excluded.name, status = excluded.status returning id into pid;
  perform iam.audit('logistics.provider_upserted', 'logistics_provider', pid, 'organization', p_org, p_reason,
    jsonb_build_object('status', p_status));
  return pid;
end $$;
create or replace function public.logistics_upsert_hub(p_provider uuid, p_hub uuid, p_name text, p_territory uuid, p_status public.logistics_status, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare hid uuid;
begin
  if auth.uid() is null or not iam.can_global('logistics.configure') then
    raise exception 'logistics.configure requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if p_hub is null then
    insert into public.hubs (provider_id, name, territory_id, status) values (p_provider, p_name, p_territory, p_status) returning id into hid;
  else
    update public.hubs set name = p_name, territory_id = p_territory, status = p_status where id = p_hub and provider_id = p_provider returning id into hid;
    if hid is null then raise exception 'Hub introuvable' using errcode = 'P0002'; end if;
  end if;
  perform iam.audit('logistics.hub_upserted', 'hub', hid, 'global', null, p_reason, jsonb_build_object('status', p_status));
  return hid;
end $$;
revoke all on function public.logistics_upsert_provider(uuid, text, public.logistics_status, text),
  public.logistics_upsert_hub(uuid, uuid, text, uuid, public.logistics_status, text),
  iam.provider_org_is_logistics() from public, anon, authenticated;
grant execute on function public.logistics_upsert_provider(uuid, text, public.logistics_status, text),
  public.logistics_upsert_hub(uuid, uuid, text, uuid, public.logistics_status, text) to authenticated;
