drop function if exists public.config_propose_billing_defaults();
-- Restaure iam.billing_enforce de la migration 0028 (sans relance préalable) :
create or replace function iam.billing_enforce() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare rule public.config_rule_versions; grace integer; o record; n integer := 0;
begin
  rule := public.config_resolve('billing.seller', now(), '{}'::jsonb);
  grace := (rule.params ->> 'suspend_after_days')::integer;
  if rule.id is null or grace is null or grace < 0 then
    raise exception 'Facturation non configurée' using errcode = '23514'; end if;
  for o in select distinct i.organization_id from public.seller_invoices i join public.organizations g on g.id = i.organization_id
           where i.status = 'issued' and i.due_at + make_interval(days => grace) < now() and g.status = 'validated' order by 1 loop
    update public.organizations set status = 'suspended' where id = o.organization_id;
    insert into public.billing_suspensions (organization_id) values (o.organization_id) on conflict do nothing;
    perform iam.audit('billing.suspended', 'organization', o.organization_id, 'organization', o.organization_id,
      'facture mensuelle impayée', '{}'::jsonb);
    n := n + 1;
  end loop;
  return n;
end $$;

drop function if exists iam.billing_remind();
alter table public.seller_invoices drop column if exists reminded_at;
