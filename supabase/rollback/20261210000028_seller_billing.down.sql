drop function if exists public.invoice_mark_paid(uuid, text);
drop function if exists public.billing_enforce_job();
drop function if exists public.billing_generate_job();
drop function if exists public.billing_enforce();
drop function if exists public.billing_generate(date);
drop function if exists iam.billing_enforce();
drop function if exists iam.billing_generate(date);
drop function if exists public.seller_contract_set(uuid, text, date, boolean);
drop table if exists public.billing_suspensions;
drop table if exists public.seller_invoices;
drop type if exists public.invoice_status;
drop table if exists public.seller_contracts;
delete from public.role_permissions where permission = 'billing.manage';
delete from public.permissions where key = 'billing.manage';
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('mentouji-billing-generate'); perform cron.unschedule('mentouji-billing-enforce');
  end if;
end $$;
