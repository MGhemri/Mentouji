-- Retour arrière de 20261210000009 (les valeurs d'enum ajoutées en 0008 ne peuvent pas être retirées proprement :
-- elles restent inutilisées). Supprimer d'abord toute attribution LOGISTICS_OPERATOR et organisation LOGISTICS.
drop function if exists public.logistics_upsert_hub(uuid, uuid, text, uuid, public.logistics_status, text);
drop function if exists public.logistics_upsert_provider(uuid, text, public.logistics_status, text);
drop table if exists public.hubs;
drop table if exists public.logistics_providers;
drop function if exists iam.provider_org_is_logistics();
drop type if exists public.logistics_status;
delete from public.role_permissions where permission like 'logistics.%';
delete from public.permissions where key like 'logistics.%';
-- Le trigger de cohérence retrouve sa définition de 20261210000002_iam_functions.sql (à rejouer si nécessaire).
