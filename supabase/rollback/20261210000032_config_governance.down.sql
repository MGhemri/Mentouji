-- Retire l'aperçu et les droits de 0032. Les fonctions grant_role / revoke_role / config_set_status
-- sont à restaurer depuis 20261210000003, 20261210000004 et 20261210000006 (double validation).
drop function if exists public.config_preview(text, integer);
delete from public.role_permissions where role = 'MANAGER'
  and permission in ('config.read','config.manage','config.publish','finance.config.prepare','finance.config.approve',
                     'billing.manage','payment.verify','logistics.read','logistics.configure','role.assign');
delete from public.role_permissions where permission = 'role.assign.privileged';
delete from public.permissions where key = 'role.assign.privileged';
