-- E2.0 : moteur de configuration métier versionné et feature flags (docs/CONFIGURATION.md).
-- Aucune valeur commerciale n'est insérée ici : taux, tarifs, zones, prestataires viennent de versions
-- créées par l'administration. Versions immuables ; un retour arrière est une NOUVELLE version.

-- 1. Permissions : publication distincte de la préparation; finance séparée (double validation).
insert into public.permissions (key, description) values
  ('config.publish', 'Valider et activer une version de configuration (différent de l''auteur)'),
  ('finance.config.prepare', 'Préparer une version de règle financière (commission, frais, reversement)'),
  ('finance.config.approve', 'Approuver et activer une version de règle financière (différent de l''auteur)');
insert into public.role_permissions (role, permission) values
  ('ADMIN', 'config.publish'), ('ADMIN', 'finance.config.prepare'), ('ADMIN', 'finance.config.approve');

-- 2. Versions de règles.
create type public.config_scope as enum ('global', 'category', 'seller', 'b2c', 'b2b', 'contract', 'zone');
create type public.config_status as enum ('draft', 'validated', 'active', 'retired');

create table public.config_rule_versions (
  id uuid primary key default gen_random_uuid(),
  rule_key text not null check (rule_key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'),
  version integer not null check (version > 0),
  scope public.config_scope not null default 'global',
  scope_ref text,
  priority integer not null default 0,
  valid_from timestamptz not null,
  valid_to timestamptz,
  status public.config_status not null default 'draft',
  params jsonb not null check (jsonb_typeof(params) = 'object'),
  author_id uuid not null references public.profiles (id),
  approved_by uuid references public.profiles (id),
  reason text not null check (length(btrim(reason)) > 0),
  derived_from integer,
  created_at timestamptz not null default now(),
  unique (rule_key, version),
  check (valid_to is null or valid_to > valid_from),
  check ((scope in ('global', 'b2c', 'b2b')) = (scope_ref is null)),
  check (status not in ('active') or approved_by is not null)
);
create index config_rule_lookup on public.config_rule_versions (rule_key, status, valid_from);
alter table public.config_rule_versions enable row level security;
create policy config_rule_select on public.config_rule_versions for select to authenticated
  using (iam.can_global('config.read'));
grant select on public.config_rule_versions to authenticated;

-- Immuabilité : seules les colonnes d'état peuvent évoluer, jamais le contenu.
create or replace function iam.config_rule_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Version de règle non supprimable' using errcode = '42501'; end if;
  if (new.rule_key, new.version, new.scope, new.scope_ref, new.priority, new.valid_from, new.valid_to,
      new.params, new.author_id, new.reason, new.derived_from)
     is distinct from
     (old.rule_key, old.version, old.scope, old.scope_ref, old.priority, old.valid_from, old.valid_to,
      old.params, old.author_id, old.reason, old.derived_from) then
    raise exception 'Version de règle immuable : créer une nouvelle version' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger config_rule_immutable before update or delete on public.config_rule_versions
  for each row execute function iam.config_rule_guard();

-- Droit requis selon la famille de règle (finance.* : permissions séparées).
create or replace function iam.config_perm(p_key text, p_action text) returns text
language sql immutable as $$
  select case
    when p_key like 'finance.%' and p_action = 'prepare' then 'finance.config.prepare'
    when p_key like 'finance.%' then 'finance.config.approve'
    when p_action = 'prepare' then 'config.manage'
    else 'config.publish' end;
$$;

-- 3. Création d'un brouillon (nouvelle version).
create or replace function public.config_create_draft(
  p_key text, p_scope public.config_scope, p_scope_ref text, p_priority integer,
  p_valid_from timestamptz, p_valid_to timestamptz, p_params jsonb, p_reason text
) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v integer;
begin
  if auth.uid() is null or not iam.can_global(iam.config_perm(p_key, 'prepare')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('config:' || p_key));
  select coalesce(max(version), 0) + 1 into v from public.config_rule_versions where rule_key = p_key;
  insert into public.config_rule_versions (rule_key, version, scope, scope_ref, priority, valid_from, valid_to, params, author_id, reason)
  values (p_key, v, p_scope, p_scope_ref, p_priority, p_valid_from, p_valid_to, p_params, auth.uid(), p_reason);
  perform iam.audit('config.draft_created', 'config_rule', null, 'global', null, p_reason,
    jsonb_build_object('rule_key', p_key, 'version', v));
  return v;
end $$;

-- 4. Changement d'état : draft -> validated -> active -> retired (ou retrait direct).
--    Activation : approbateur ≠ auteur; conflit de même priorité/portée avec période chevauchante refusé.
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
  if not ((r.status, p_to) in (('draft','validated'), ('validated','active'), ('draft','retired'),
                               ('validated','retired'), ('active','retired'))) then
    raise exception 'Transition % -> % interdite', r.status, p_to using errcode = '23514'; end if;
  if p_to = 'validated' and not iam.can_global(iam.config_perm(p_key, 'prepare')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_to in ('active', 'retired') and not iam.can_global(iam.config_perm(p_key, 'approve')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_to = 'active' then
    if r.author_id = auth.uid() then
      raise exception 'Double validation : l''approbateur doit différer de l''auteur' using errcode = '42501'; end if;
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

-- 5. Retour arrière = nouvelle version brouillon copiant une version antérieure.
create or replace function public.config_rollback(p_key text, p_to_version integer, p_reason text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.config_rule_versions; v integer;
begin
  if auth.uid() is null or not iam.can_global(iam.config_perm(p_key, 'prepare')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('config:' || p_key));
  select * into r from public.config_rule_versions where rule_key = p_key and version = p_to_version;
  if r.id is null then raise exception 'Version introuvable' using errcode = 'P0002'; end if;
  select max(version) + 1 into v from public.config_rule_versions where rule_key = p_key;
  insert into public.config_rule_versions (rule_key, version, scope, scope_ref, priority, valid_from, valid_to, params, author_id, reason, derived_from)
  values (p_key, v, r.scope, r.scope_ref, r.priority, now(), null, r.params, auth.uid(), p_reason, p_to_version);
  perform iam.audit('config.rollback_drafted', 'config_rule', null, 'global', null, p_reason,
    jsonb_build_object('rule_key', p_key, 'from_version', p_to_version, 'new_version', v));
  return v;
end $$;

-- 6. Résolution déterministe : règle active valide à l'instant `p_at`, la plus prioritaire; à priorité
--    égale, portée la plus spécifique (contract > seller > category > zone > b2b/b2c > global), puis version la plus récente.
--    Contexte : {"category": "...", "seller": "...", "zone": "...", "contract": "...", "segment": "b2c|b2b"}.
create or replace function public.config_resolve(p_key text, p_at timestamptz, p_context jsonb default '{}'::jsonb)
returns public.config_rule_versions language sql stable security definer set search_path = public, pg_temp as $$
  select r.* from public.config_rule_versions r
  where r.rule_key = p_key and r.status = 'active'
    and r.valid_from <= p_at and (r.valid_to is null or p_at < r.valid_to)
    and case r.scope
      when 'global' then true
      when 'b2c' then p_context ->> 'segment' = 'b2c'
      when 'b2b' then p_context ->> 'segment' = 'b2b'
      else r.scope_ref = p_context ->> r.scope::text end
  order by r.priority desc,
    case r.scope when 'contract' then 5 when 'seller' then 4 when 'category' then 3 when 'zone' then 2
                 when 'b2b' then 1 when 'b2c' then 1 else 0 end desc,
    r.version desc
  limit 1;
$$;

-- 7. Feature flags serveur : défaut sûr = désactivé; surcharge la plus spécifique l'emporte.
create table public.feature_flags (
  flag text primary key check (flag ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'),
  enabled boolean not null default false,
  description text not null,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
create table public.feature_flag_overrides (
  flag text not null references public.feature_flags (flag) on delete cascade,
  scope text not null check (scope in ('segment', 'zone', 'seller')),
  scope_ref text not null,
  enabled boolean not null,
  primary key (flag, scope, scope_ref)
);
alter table public.feature_flags enable row level security;
alter table public.feature_flag_overrides enable row level security;
create policy flags_select on public.feature_flags for select to authenticated using (iam.can_global('config.read'));
create policy flag_overrides_select on public.feature_flag_overrides for select to authenticated using (iam.can_global('config.read'));
grant select on public.feature_flags, public.feature_flag_overrides to authenticated;

-- Drapeaux initiaux : tous désactivés (aucune fonctionnalité non implémentée n'est activable par défaut).
insert into public.feature_flags (flag, description) values
  ('logistics.multi_store.b2c', 'Panier multi-boutiques B2C si solution logistique éligible (D-V5)'),
  ('logistics.multi_store.b2b', 'Panier multi-boutiques B2B si solution logistique éligible (D-V5)'),
  ('business.quotes', 'Devis simple Mentouji Business (B2B-01)'),
  ('payments.online', 'Paiement électronique (aucun encaissement réel sans autorisation)');

create or replace function public.feature_enabled(p_flag text, p_context jsonb default '{}'::jsonb) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select o.enabled from public.feature_flag_overrides o
      where o.flag = p_flag and o.scope_ref = p_context ->> o.scope
      order by case o.scope when 'seller' then 3 when 'zone' then 2 else 1 end desc limit 1),
    (select f.enabled from public.feature_flags f where f.flag = p_flag),
    false);
$$;

create or replace function public.set_feature_flag(
  p_flag text, p_enabled boolean, p_scope text, p_scope_ref text, p_reason text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('config.publish') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if not exists (select 1 from public.feature_flags where flag = p_flag) then
    raise exception 'Drapeau inconnu' using errcode = 'P0002'; end if;
  if p_scope is null then
    update public.feature_flags set enabled = p_enabled, updated_by = auth.uid(), updated_at = now() where flag = p_flag;
  else
    insert into public.feature_flag_overrides (flag, scope, scope_ref, enabled) values (p_flag, p_scope, p_scope_ref, p_enabled)
    on conflict (flag, scope, scope_ref) do update set enabled = excluded.enabled;
  end if;
  perform iam.audit('feature_flag.set', 'feature_flag', null, 'global', null, p_reason,
    jsonb_build_object('flag', p_flag, 'enabled', p_enabled, 'scope', p_scope, 'scope_ref', p_scope_ref));
end $$;

revoke all on function public.config_create_draft(text, public.config_scope, text, integer, timestamptz, timestamptz, jsonb, text),
  public.config_set_status(text, integer, public.config_status, text),
  public.config_rollback(text, integer, text),
  public.config_resolve(text, timestamptz, jsonb),
  public.feature_enabled(text, jsonb),
  public.set_feature_flag(text, boolean, text, text, text) from public, anon;
revoke all on function iam.config_perm(text, text), iam.config_rule_guard() from public, anon, authenticated;
grant execute on function public.config_create_draft(text, public.config_scope, text, integer, timestamptz, timestamptz, jsonb, text),
  public.config_set_status(text, integer, public.config_status, text),
  public.config_rollback(text, integer, text),
  public.feature_enabled(text, jsonb),
  public.set_feature_flag(text, boolean, text, text, text) to authenticated;
-- La résolution des règles est réservée au serveur (service_role) : un client ne lit pas les taux.
grant execute on function public.config_resolve(text, timestamptz, jsonb) to service_role;
