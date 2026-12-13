-- Retour arrière de 20261210000011_onboarding.sql (rejouer set_organization_status de 20261210000004_iam_hardening.sql).
drop function if exists public.organization_apply(public.org_type, text, uuid);
alter table public.memberships drop column if exists is_owner;
delete from public.iam_settings where key = 'max_open_applications_per_user';
alter table public.iam_settings drop constraint if exists iam_settings_has_value;
alter table public.iam_settings drop column if exists int_value;
-- Puis : alter table public.iam_settings alter column bool_value set not null;
