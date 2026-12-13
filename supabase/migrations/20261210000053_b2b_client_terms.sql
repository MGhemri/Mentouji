-- Taux B2B négociés par client (décision de Neo, 13/12) : les trois valeurs B2B (coût de service des acheteurs professionnels, commission B2B réduite
-- des producteurs, prix de la mise en avant) restent réglables dans `/reglages` par l'administrateur et le manager (règles versionnées). En plus, un taux
-- PAR CLIENT peut remplacer le taux général pour le coût de service (acheteur professionnel) ou la commission B2B (producteur) :
--   - administrateur et manager : n'importe quel client, sans plancher ;
--   - commercial : seulement ses dossiers affectés, et jamais sous la marge minimale que le manager a bloquée ;
--   - tant que le manager n'a pas fixé de plancher, un commercial ne peut rien régler.
-- Aucun taux n'est fourni par défaut. La facturation mensuelle applique le taux du client s'il existe, sinon le taux général.
insert into public.permissions (key, description) values
  ('b2b.terms.set', 'Régler les taux B2B d''un client (commercial : dossiers affectés, au-dessus du plancher)'),
  ('b2b.terms.floor', 'Fixer la marge minimale B2B que les commerciaux ne peuvent pas franchir');
insert into public.role_permissions (role, permission) values
  ('COMMERCIAL', 'b2b.terms.set'), ('MANAGER', 'b2b.terms.set'), ('ADMIN', 'b2b.terms.set'),
  ('MANAGER', 'b2b.terms.floor'), ('ADMIN', 'b2b.terms.floor');

create table public.b2b_floors (
  singleton boolean primary key default true check (singleton),
  service_fee_min_percent numeric check (service_fee_min_percent is null or (service_fee_min_percent >= 0 and service_fee_min_percent <= 100)),
  commission_min_percent numeric check (commission_min_percent is null or (commission_min_percent >= 0 and commission_min_percent <= 100))
);
insert into public.b2b_floors default values;
create table public.b2b_client_terms (
  organization_id uuid primary key references public.organizations (id),
  service_fee_percent numeric check (service_fee_percent is null or (service_fee_percent >= 0 and service_fee_percent <= 100)),
  b2b_commission_percent numeric check (b2b_commission_percent is null or (b2b_commission_percent >= 0 and b2b_commission_percent <= 100)),
  set_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
alter table public.b2b_floors enable row level security;
alter table public.b2b_client_terms enable row level security;
create policy b2b_floors_select on public.b2b_floors for select to authenticated using (iam.can_global('b2b.terms.set'));
create policy b2b_terms_select on public.b2b_client_terms for select to authenticated using (iam.can_on_org('b2b.terms.set', organization_id));
grant select on public.b2b_floors, public.b2b_client_terms to authenticated;

create or replace function public.b2b_floors_set(p_service_min numeric, p_commission_min numeric, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('b2b.terms.floor') then raise exception 'b2b.terms.floor requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  update public.b2b_floors set service_fee_min_percent = p_service_min, commission_min_percent = p_commission_min;
  perform iam.audit('b2b.floors_set', 'b2b_floors', null, 'global', null, p_reason,
    jsonb_build_object('service_fee_min_percent', p_service_min, 'commission_min_percent', p_commission_min));
end $$;

-- Règle le taux d'un client : coût de service pour une organisation BUSINESS, commission B2B pour une organisation SELLER ; null efface le taux client.
create or replace function public.b2b_client_terms_set(p_org uuid, p_percent numeric, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare typ text; fl public.b2b_floors; privileged boolean; minp numeric;
begin
  if auth.uid() is null or not iam.can_on_org('b2b.terms.set', p_org) then raise exception 'Client hors de votre périmètre' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  select type::text into typ from public.organizations where id = p_org;
  if typ not in ('BUSINESS', 'SELLER') then raise exception 'Organisation sans taux B2B' using errcode = '23514'; end if;
  if p_percent is not null and (p_percent < 0 or p_percent > 100) then raise exception 'Taux invalide' using errcode = '23514'; end if;
  privileged := iam.can_global('b2b.terms.floor');
  if p_percent is not null and not privileged then
    select * into fl from public.b2b_floors;
    minp := case when typ = 'BUSINESS' then fl.service_fee_min_percent else fl.commission_min_percent end;
    if minp is null then raise exception 'Marge minimale non fixée par le manager' using errcode = '23514'; end if;
    if p_percent < minp then raise exception 'Taux inférieur à la marge minimale (%)', minp using errcode = '23514'; end if;
  end if;
  insert into public.b2b_client_terms (organization_id, service_fee_percent, b2b_commission_percent, set_by)
  values (p_org, case when typ = 'BUSINESS' then p_percent end, case when typ = 'SELLER' then p_percent end, auth.uid())
  on conflict (organization_id) do update set
    service_fee_percent = case when typ = 'BUSINESS' then p_percent else public.b2b_client_terms.service_fee_percent end,
    b2b_commission_percent = case when typ = 'SELLER' then p_percent else public.b2b_client_terms.b2b_commission_percent end,
    set_by = auth.uid(), updated_at = now();
  perform iam.audit('b2b.client_terms_set', 'organization', p_org, 'organization', p_org, p_reason, jsonb_build_object('type', typ, 'percent', p_percent));
end $$;
revoke all on function public.b2b_floors_set(numeric, numeric, text), public.b2b_client_terms_set(uuid, numeric, text) from public, anon;
grant execute on function public.b2b_floors_set(numeric, numeric, text), public.b2b_client_terms_set(uuid, numeric, text) to authenticated;

-- Facturation mensuelle : le taux du client remplace le taux général (version de 0031 + taux par client).
create or replace function iam.billing_generate(p_period date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare srule public.config_rule_versions; brule public.config_rule_versions;
        fee bigint; pct numeric; bpct numeric; due integer; o record; gmv_c bigint; gmv_b bigint; extras bigint; amt bigint;
        vat_pct numeric; vat bigint; n integer := 0; pub jsonb; seq integer;
        spct numeric; bdue integer; nfree integer; bpct_o numeric; spct_o numeric;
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
      bpct_o := coalesce((select t.b2b_commission_percent from public.b2b_client_terms t where t.organization_id = o.organization_id), bpct);
      amt := fee + floor(gmv_c * pct / 100) + floor(gmv_b * bpct_o / 100) + extras;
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
      spct_o := coalesce((select t.service_fee_percent from public.b2b_client_terms t where t.organization_id = o.organization_id), spct);
      amt := floor(base * spct_o / 100);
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
