drop function if exists public.privacy_purge_expired();
drop function if exists public.account_erase();
drop function if exists public.account_export();
delete from public.iam_settings where key = 'cart_retention_days';
