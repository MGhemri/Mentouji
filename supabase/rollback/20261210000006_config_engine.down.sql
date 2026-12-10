-- Retour arrière de 20261210000006_config_engine.sql (propriétaire de la base, hors API).
-- ATTENTION : supprime les versions de règles et drapeaux ; exporter d'abord si des données existent.
drop function if exists public.set_feature_flag(text, boolean, text, text, text);
drop function if exists public.feature_enabled(text, jsonb);
drop function if exists public.config_resolve(text, timestamptz, jsonb);
drop function if exists public.config_rollback(text, integer, text);
drop function if exists public.config_set_status(text, integer, public.config_status, text);
drop function if exists public.config_create_draft(text, public.config_scope, text, integer, timestamptz, timestamptz, jsonb, text);
drop table if exists public.feature_flag_overrides;
drop table if exists public.feature_flags;
drop table if exists public.config_rule_versions;
drop function if exists iam.config_rule_guard();
drop function if exists iam.config_perm(text, text);
drop type if exists public.config_status;
drop type if exists public.config_scope;
delete from public.role_permissions where permission in ('config.publish', 'finance.config.prepare', 'finance.config.approve');
delete from public.permissions where key in ('config.publish', 'finance.config.prepare', 'finance.config.approve');
