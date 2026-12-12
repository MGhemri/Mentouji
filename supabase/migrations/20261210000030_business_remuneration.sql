-- Rémunération B2B décidée par le propriétaire (11/12) : PAS d'abonnement pour les acheteurs professionnels ; un coût de service calculé
-- sur chaque achat B2B (commande issue d'un devis), avec N achats gratuits le premier mois puis M par mois ; une commission RÉDUITE
-- pour le vendeur sur les commandes B2B, dans la même facture mensuelle ; une option payante de mise en avant du producteur.
-- TAUX NON FIXÉS : « à fixer » par le propriétaire, règles versionnées modifiables au back-office (brouillon + second administrateur) :
--   billing.business : service_fee_percent (null = non configuré, rien n'est facturé), free_first_month, free_per_month, due_days
--   billing.seller   : paramètre optionnel b2b_commission_percent (absent = même taux que le B2C)
--   billing.featured : price_cents_per_month (null = option indisponible)
alter table public.seller_invoices add column kind text not null default 'seller_monthly'
  check (kind in ('seller_monthly', 'business_service'));
alter table public.seller_invoices add column lines jsonb not null default '{}'::jsonb;

create table public.store_featured (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  starts_on date not null,
  ends_on date not null check (ends_on > starts_on),
  price_cents bigint not null check (price_cents >= 0),
  billed boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
alter table public.store_featured enable row level security;
create policy featured_select on public.store_featured for select to authenticated
  using (iam.can_on_store('store.read', store_id) or iam.can_global('billing.manage'));
grant select on public.store_featured to authenticated;

create or replace function iam.store_is_featured(p_store uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.store_featured where store_id = p_store and starts_on <= current_date and current_date < ends_on);
$$;
revoke all on function iam.store_is_featured(uuid) from public;
grant execute on function iam.store_is_featured(uuid) to authenticated;

create or replace function public.store_feature_buy(p_store uuid, p_months integer)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare rule public.config_rule_versions; price bigint; fid uuid; org uuid; start date;
begin
  if auth.uid() is null or not iam.can_on_store('store.manage', p_store) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_months is null or p_months < 1 or p_months > 12 then raise exception 'Durée invalide' using errcode = '23514'; end if;
  select organization_id into org from public.stores where id = p_store;
  if not iam.org_validated(org) then raise exception 'Organisation non opérationnelle' using errcode = '23514'; end if;
  rule := public.config_resolve('billing.featured', now(), '{}'::jsonb);
  price := (rule.params ->> 'price_cents_per_month')::bigint;
  if rule.id is null or price is null or price < 0 then raise exception 'Mise en avant non configurée' using errcode = '23514'; end if;
  select coalesce(max(ends_on), current_date) into start from public.store_featured where store_id = p_store and ends_on > current_date;
  insert into public.store_featured (store_id, starts_on, ends_on, price_cents, created_by)
  values (p_store, start, (start + make_interval(months => p_months))::date, price * p_months, auth.uid()) returning id into fid;
  perform iam.audit('store.featured', 'store', p_store, 'organization', org, null, jsonb_build_object('months', p_months, 'price_cents', price * p_months));
  return fid;
end $$;
revoke all on function public.store_feature_buy(uuid, integer) from public, anon;
grant execute on function public.store_feature_buy(uuid, integer) to authenticated;

-- Émission mensuelle (remplace la version de 0028) : factures vendeurs (commission B2C/B2B + mises en avant) et coût de service B2B.
create or replace function iam.billing_generate(p_period date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare srule public.config_rule_versions; brule public.config_rule_versions;
        fee bigint; pct numeric; bpct numeric; due integer; o record; gmv_c bigint; gmv_b bigint; extras bigint; amt bigint;
        vat_pct numeric; vat bigint; n integer := 0; pub jsonb; seq integer;
        spct numeric; bdue integer; free_first integer; free_next integer; first_month date; nfree integer;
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
    free_first := coalesce((brule.params ->> 'free_first_month')::integer, 0);
    free_next := coalesce((brule.params ->> 'free_per_month')::integer, 0);
    for o in select distinct q.buyer_org_id as organization_id from public.quotes q join public.orders od on od.id = q.order_id
             join public.organizations g on g.id = q.buyer_org_id
             where od.status <> 'cancelled' and g.status = 'validated'
               and od.created_at >= p_period and od.created_at < (p_period + interval '1 month') order by 1 loop
      continue when exists (select 1 from public.seller_invoices where organization_id = o.organization_id and period = p_period);
      select date_trunc('month', min(od.created_at))::date into first_month from public.quotes q join public.orders od on od.id = q.order_id
        where q.buyer_org_id = o.organization_id and od.status <> 'cancelled';
      nfree := case when first_month = p_period then free_first else free_next end;
      with ranked as (
        select od.total_cents, row_number() over (order by od.created_at, od.id) rn
        from public.quotes q join public.orders od on od.id = q.order_id
        where q.buyer_org_id = o.organization_id and od.status <> 'cancelled'
          and od.created_at >= p_period and od.created_at < (p_period + interval '1 month'))
      select count(*), count(*) filter (where rn <= nfree), coalesce(sum(total_cents) filter (where rn > nfree), 0)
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
      '{"service_fee_percent":null,"free_first_month":3,"free_per_month":2,"due_days":15,"to_fix":["service_fee_percent"]}'::jsonb,
      'Coût de service B2B sur chaque achat : 3 achats gratuits le premier mois puis 2 par mois ; taux à fixer');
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
