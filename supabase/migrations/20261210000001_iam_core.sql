-- E1 / IAM, organisations, boutiques. Portable Supabase / PostgreSQL 16.
-- Dépend des fonctions auth.uid() et auth.jwt() (fournies par Supabase; shim en test).
create extension if not exists pgcrypto;

create schema if not exists iam;

create type public.app_role as enum
  ('BUYER', 'BUSINESS_BUYER', 'SELLER', 'COMMERCIAL', 'MANAGER', 'ADMIN');
create type public.scope_type as enum ('global', 'organization', 'store', 'territory');
create type public.org_type as enum ('SELLER', 'BUSINESS');
create type public.dossier_status as enum
  ('draft', 'submitted', 'under_review', 'validated', 'rejected', 'suspended');
create type public.store_status as enum ('draft', 'submitted', 'active', 'rejected', 'archived');
create type public.membership_status as enum ('invited', 'active', 'revoked');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  locale text not null default 'fr' check (locale in ('fr', 'ar')),
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.territories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  created_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  type public.org_type not null,
  name text not null check (length(btrim(name)) > 0),
  status public.dossier_status not null default 'draft',
  territory_id uuid references public.territories (id),
  created_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  status public.membership_status not null default 'invited',
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (user_id, organization_id)
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name text not null check (length(btrim(name)) > 0),
  status public.store_status not null default 'draft',
  created_at timestamptz not null default now()
);
create index stores_org_idx on public.stores (organization_id);

-- Matrice des droits en données (et non dans les clients).
create table public.permissions (
  key text primary key,
  description text not null
);
create table public.role_permissions (
  role public.app_role not null,
  permission text not null references public.permissions (key),
  primary key (role, permission)
);

create table public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  scope_type public.scope_type not null default 'global',
  scope_id uuid,
  granted_by uuid references public.profiles (id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id),
  check ((scope_type = 'global') = (scope_id is null))
);
create unique index role_assignments_active_uniq
  on public.role_assignments (user_id, role, scope_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where revoked_at is null;
create index role_assignments_user_idx on public.role_assignments (user_id) where revoked_at is null;

-- Journal d'audit append-only.
create table public.audit_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  target_type text not null,
  target_id uuid,
  scope_type public.scope_type not null default 'global',
  scope_id uuid,
  reason text,
  details jsonb not null default '{}'::jsonb
);
create index audit_scope_idx on public.audit_events (scope_type, scope_id);

create or replace function iam.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'audit_events est en ajout seul (append-only)' using errcode = '42501';
end $$;
create trigger audit_no_update_delete before update or delete on public.audit_events
  for each row execute function iam.forbid_change();
create trigger audit_no_truncate before truncate on public.audit_events
  for each statement execute function iam.forbid_change();

-- Réglages IAM (défaut sûr : MFA exigée pour les rôles internes).
create table public.iam_settings (
  key text primary key,
  bool_value boolean not null
);
insert into public.iam_settings (key, bool_value) values ('mfa_required_for_internal', true);

-- Permissions et matrice rôle -> permission (docs/ARCHITECTURE.md > RBAC).
insert into public.permissions (key, description) values
  ('org.read', 'Lire une organisation dans son périmètre'),
  ('org.members.manage', 'Gérer les membres d''une organisation'),
  ('store.read', 'Lire les boutiques (y compris non publiées) dans le périmètre'),
  ('store.manage', 'Créer et modifier les boutiques de son organisation'),
  ('store.moderate', 'Publier ou retirer une boutique (modération)'),
  ('dossier.prepare', 'Préparer un dossier vendeur ou professionnel'),
  ('dossier.validate', 'Valider, refuser ou suspendre un dossier'),
  ('role.assign', 'Attribuer ou retirer des rôles'),
  ('audit.read', 'Consulter le journal d''audit dans le périmètre'),
  ('config.read', 'Lire la configuration métier'),
  ('config.manage', 'Gérer la configuration métier');

insert into public.role_permissions (role, permission) values
  ('BUSINESS_BUYER', 'org.read'), ('BUSINESS_BUYER', 'org.members.manage'),
  ('SELLER', 'org.read'), ('SELLER', 'org.members.manage'),
  ('SELLER', 'store.read'), ('SELLER', 'store.manage'),
  ('COMMERCIAL', 'org.read'), ('COMMERCIAL', 'store.read'), ('COMMERCIAL', 'dossier.prepare'),
  ('MANAGER', 'org.read'), ('MANAGER', 'store.read'), ('MANAGER', 'dossier.prepare'),
  ('MANAGER', 'dossier.validate'), ('MANAGER', 'audit.read'),
  ('ADMIN', 'org.read'), ('ADMIN', 'org.members.manage'), ('ADMIN', 'store.read'),
  ('ADMIN', 'store.moderate'), ('ADMIN', 'dossier.prepare'), ('ADMIN', 'dossier.validate'),
  ('ADMIN', 'role.assign'), ('ADMIN', 'audit.read'), ('ADMIN', 'config.read'), ('ADMIN', 'config.manage');
