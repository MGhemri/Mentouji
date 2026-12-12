-- Restaure iam.billing_generate de la migration 0028 puis retire les objets de 0030.
create or replace function iam.billing_generate(p_period date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare rule public.config_rule_versions; fee bigint; pct numeric; due integer; o record; gmv bigint; amt bigint;
        vat_pct numeric; vat bigint; n integer := 0; pub jsonb; seq integer;
begin
  if p_period <> date_trunc('month', p_period)::date then raise exception 'Période invalide' using errcode = '23514'; end if;
  rule := public.config_resolve('billing.seller', now(), '{}'::jsonb);
  fee := (rule.params ->> 'monthly_fee_cents')::bigint;
  due := (rule.params ->> 'due_days')::integer;
  if rule.id is null or fee is null or due is null or fee < 0 or due < 1 then
    raise exception 'Facturation non configurée' using errcode = '23514'; end if;
  pct := coalesce((rule.params ->> 'commission_percent')::numeric, 0);
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into pub from public.publisher_info;
  vat_pct := coalesce(nullif(replace(pub ->> 'vat_rate', ',', '.'), '')::numeric, 0);
  perform pg_advisory_xact_lock(hashtext('billing:' || p_period::text));
  for o in select c.organization_id from public.seller_contracts c join public.organizations g on g.id = c.organization_id
           where c.active and g.status = 'validated' order by 1 loop
    continue when exists (select 1 from public.seller_invoices where organization_id = o.organization_id and period = p_period);
    select coalesce(sum(od.total_cents), 0) into gmv from public.orders od join public.stores s on s.id = od.store_id
      where s.organization_id = o.organization_id and od.status = 'delivered'
        and od.created_at >= p_period and od.created_at < (p_period + interval '1 month');
    amt := fee + floor(gmv * pct / 100);
    vat := floor(amt * vat_pct / 100);
    select count(*) + 1 into seq from public.seller_invoices where period = p_period;
    insert into public.seller_invoices (organization_id, period, number, amount_cents, vat_cents, total_cents, publisher, due_at)
    values (o.organization_id, p_period, 'MJ-' || to_char(p_period, 'YYYYMM') || '-' || lpad(seq::text, 4, '0'), amt, vat, amt + vat,
            pub, now() + make_interval(days => due));
    n := n + 1;
  end loop;
  return n;
end $$;

drop function if exists public.config_propose_business_defaults();
drop function if exists public.store_feature_buy(uuid, integer);
drop function if exists iam.store_is_featured(uuid);
drop table if exists public.store_featured;
alter table public.seller_invoices drop column if exists lines, drop column if exists kind;
