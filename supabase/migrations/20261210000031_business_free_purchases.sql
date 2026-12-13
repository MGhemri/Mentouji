-- Correction du propriétaire (11/12) : il n'y a PAS de « 2 achats gratuits par mois ». Seuls les 3 PREMIERS achats B2B d'une organisation
-- acheteuse sont sans coût de service (seule la commission réduite du producteur s'applique) ; ensuite chaque achat B2B est soumis au
-- coût de service. Paramètre `free_purchases` (au lieu de free_first_month / free_per_month) de la règle `billing.business`.
-- Émission mensuelle (remplace la version de 0028) : factures vendeurs (commission B2C/B2B + mises en avant) et coût de service B2B.
create or replace function iam.billing_generate(p_period date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare srule public.config_rule_versions; brule public.config_rule_versions;
        fee bigint; pct numeric; bpct numeric; due integer; o record; gmv_c bigint; gmv_b bigint; extras bigint; amt bigint;
        vat_pct numeric; vat bigint; n integer := 0; pub jsonb; seq integer;
        spct numeric; bdue integer; nfree integer;
        cnt integer; free_cnt integer; base bigint;
begin
  if p_period <> date_trunc('month', p_period)::date then raise exception 'Période invalide' using errcode = '23514'; end if;
  srule := public.config_resolve('billing.seller', now(), '{}'::jsonb);
  brule := public.config_resolve('billing.business', now(), '{}'::jsonb);
  fee := (srule.params ->> 'monthly_fee_cents')::bigint;
  due := (srule.params ->> 'due_days')::integer;
  spct := (brule.params ->> 'service_fee_percent')::numeric;
  bdue := coalesce((brule.params ->> 'due_days')::integer, due);
  if (srule.id is null or fee is null or due is null or fee < 0 or due < 1)
     and (brule.id is null or spct is null or bdue is null or bdue < 1) then
    raise exception 'Facturation non configurée' using errcode = '23514'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into pub from public.publisher_info;
  vat_pct := coalesce(nullif(replace(pub ->> 'vat_rate', ',', '.'), '')::numeric, 0);
  perform pg_advisory_xact_lock(hashtext('billing:' || p_period::text));
  select count(*) into seq from public.seller_invoices where period = p_period;

  if srule.id is not null and fee is not null and due is not null and fee >= 0 and due >= 1 then
    pct := coalesce((srule.params ->> 'commission_percent')::numeric, 0);
    bpct := coalesce((srule.params ->> 'b2b_commission_percent')::numeric, pct);
    for o in select c.organization_id from public.seller_contracts c join public.organizations g on g.id = c.organization_id
             where c.active and g.status = 'validated' order by 1 loop
      continue when exists (select 1 from public.seller_invoices where organization_id = o.organization_id and period = p_period);
      select coalesce(sum(od.total_cents) filter (where not exists (select 1 from public.quotes q where q.order_id = od.id)), 0),
             coalesce(sum(od.total_cents) filter (where exists (select 1 from public.quotes q where q.order_id = od.id)), 0)
        into gmv_c, gmv_b
        from public.orders od join public.stores s on s.id = od.store_id
        where s.organization_id = o.organization_id and od.status = 'delivered'
          and od.created_at >= p_period and od.created_at < (p_period + interval '1 month');
      select coalesce(sum(f.price_cents), 0) into extras from public.store_featured f join public.stores s on s.id = f.store_id
        where s.organization_id = o.organization_id and not f.billed;
      update public.store_featured f set billed = true from public.stores s
        where s.id = f.store_id and s.organization_id = o.organization_id and not f.billed;
      amt := fee + floor(gmv_c * pct / 100) + floor(gmv_b * bpct / 100) + extras;
      vat := floor(amt * vat_pct / 100);
      seq := seq + 1;
      insert into public.seller_invoices (organization_id, period, number, amount_cents, vat_cents, total_cents, publisher, due_at, lines)
      values (o.organization_id, p_period, 'MJ-' || to_char(p_period, 'YYYYMM') || '-' || lpad(seq::text, 4, '0'), amt, vat, amt + vat,
              pub, now() + make_interval(days => due),
              jsonb_build_object('commission_b2c_base', gmv_c, 'commission_b2b_base', gmv_b, 'featured_cents', extras));
      n := n + 1;
    end loop;
  end if;

  if brule.id is not null and spct is not null and bdue is not null and bdue >= 1 then
    nfree := coalesce((brule.params ->> 'free_purchases')::integer, 0);
    for o in select distinct q.buyer_org_id as organization_id from public.quotes q join public.orders od on od.id = q.order_id
             join public.organizations g on g.id = q.buyer_org_id
             where od.status <> 'cancelled' and g.status = 'validated'
               and od.created_at >= p_period and od.created_at < (p_period + interval '1 month') order by 1 loop
      continue when exists (select 1 from public.seller_invoices where organization_id = o.organization_id and period = p_period);
      with ranked as (
        select od.total_cents, row_number() over (order by od.created_at, od.id) rn,
               (od.created_at >= p_period and od.created_at < (p_period + interval '1 month')) in_period
        from public.quotes q join public.orders od on od.id = q.order_id
        where q.buyer_org_id = o.organization_id and od.status <> 'cancelled')
      select count(*) filter (where in_period), count(*) filter (where in_period and rn <= nfree),
             coalesce(sum(total_cents) filter (where in_period and rn > nfree), 0)
        into cnt, free_cnt, base from ranked;
      continue when base <= 0;
      amt := floor(base * spct / 100);
      continue when amt <= 0;
      vat := floor(amt * vat_pct / 100);
      seq := seq + 1;
      insert into public.seller_invoices (organization_id, period, number, kind, amount_cents, vat_cents, total_cents, publisher, due_at, lines)
      values (o.organization_id, p_period, 'MJ-' || to_char(p_period, 'YYYYMM') || '-' || lpad(seq::text, 4, '0'), 'business_service',
              amt, vat, amt + vat, pub, now() + make_interval(days => bdue),
              jsonb_build_object('purchases', cnt, 'free', free_cnt, 'charged_base', base));
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;

-- Brouillons proposés : gratuités décidées (3 le premier mois, puis 2 par mois) ; taux et prix « à fixer » (null).
create or replace function public.config_propose_business_defaults() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer := 0;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'Permission requise' using errcode = '42501'; end if;
  if not exists (select 1 from public.config_rule_versions where rule_key = 'billing.business') then
    perform public.config_create_draft('billing.business', 'global', null, 0, now(), null,
      '{"service_fee_percent":null,"free_purchases":3,"due_days":15,"to_fix":["service_fee_percent"]}'::jsonb,
      'Coût de service B2B sur chaque achat à partir du 4e (3 premiers achats gratuits, seule la commission producteur s''applique) ; taux à fixer');
    n := n + 1;
  end if;
  if not exists (select 1 from public.config_rule_versions where rule_key = 'billing.featured') then
    perform public.config_create_draft('billing.featured', 'global', null, 0, now(), null,
      '{"price_cents_per_month":null,"to_fix":["price_cents_per_month"]}'::jsonb, 'Option payante de mise en avant : prix à fixer');
    n := n + 1;
  end if;
  return n;
end $$;
revoke all on function public.config_propose_business_defaults() from public, anon;
grant execute on function public.config_propose_business_defaults() to authenticated;
