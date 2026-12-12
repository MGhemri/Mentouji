-- Facturation mensuelle des vendeurs (décision du propriétaire, 11/12) : le vendeur est lié à Mentouji par un contrat ; une facture
-- lui est émise chaque mois ; impayée au-delà du délai, son compte est SUSPENDU (réactivé au paiement). Aucun montant en dur : tout
-- vient de la règle versionnée `billing.seller` (monthly_fee_cents, commission_percent, due_days, suspend_after_days) et de
-- `publisher_info` (mentions et TVA, figées sur chaque facture). Le paiement de la facture est enregistré par l'administration
-- (aucun encaissement en ligne). Valeurs à décider par le propriétaire et à faire valider par l'expert-comptable.
insert into public.permissions (key, description) values ('billing.manage', 'Gérer contrats vendeurs et factures mensuelles');
insert into public.role_permissions (role, permission) values ('ADMIN', 'billing.manage');

create table public.seller_contracts (
  organization_id uuid primary key references public.organizations (id),
  reference text not null check (length(btrim(reference)) > 0),
  signed_on date not null,
  active boolean not null default true,
  updated_by uuid references public.profiles (id)
);
alter table public.seller_contracts enable row level security;
create policy contracts_select on public.seller_contracts for select to authenticated
  using (iam.can_on_org('org.read', organization_id) or iam.can_global('billing.manage'));
grant select on public.seller_contracts to authenticated;

create type public.invoice_status as enum ('issued', 'paid', 'void');
create table public.seller_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  period date not null check (period = date_trunc('month', period)::date),
  number text not null unique,
  amount_cents bigint not null check (amount_cents >= 0),
  vat_cents bigint not null check (vat_cents >= 0),
  total_cents bigint not null check (total_cents >= 0),
  status public.invoice_status not null default 'issued',
  publisher jsonb not null,
  issued_at timestamptz not null default now(),
  due_at timestamptz not null,
  paid_at timestamptz,
  unique (organization_id, period)
);
alter table public.seller_invoices enable row level security;
create policy invoices_select on public.seller_invoices for select to authenticated
  using (iam.can_on_org('org.read', organization_id) or iam.can_global('billing.manage'));
grant select on public.seller_invoices to authenticated;

-- Suspensions décidées par la facturation : seules celles-ci sont levées automatiquement au paiement.
create table public.billing_suspensions (
  organization_id uuid primary key references public.organizations (id),
  suspended_at timestamptz not null default now()
);
alter table public.billing_suspensions enable row level security;

create or replace function public.seller_contract_set(p_org uuid, p_reference text, p_signed_on date, p_active boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('billing.manage') then raise exception 'Permission requise' using errcode = '42501'; end if;
  if not exists (select 1 from public.organizations where id = p_org and type = 'SELLER') then
    raise exception 'Organisation vendeur introuvable' using errcode = 'P0002'; end if;
  insert into public.seller_contracts (organization_id, reference, signed_on, active, updated_by)
  values (p_org, p_reference, p_signed_on, p_active, auth.uid())
  on conflict (organization_id) do update set reference = excluded.reference, signed_on = excluded.signed_on,
    active = excluded.active, updated_by = excluded.updated_by;
  perform iam.audit('billing.contract', 'organization', p_org, 'organization', p_org, null,
    jsonb_build_object('reference', p_reference, 'active', p_active));
end $$;

-- Émission des factures du mois p_period (1er du mois) pour chaque vendeur validé sous contrat actif : idempotente.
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

-- Suspension des vendeurs dont une facture reste impayée au-delà du délai de tolérance.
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

create or replace function public.billing_generate(p_period date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('billing.manage') then raise exception 'Permission requise' using errcode = '42501'; end if;
  return iam.billing_generate(p_period);
end $$;
create or replace function public.billing_enforce() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('billing.manage') then raise exception 'Permission requise' using errcode = '42501'; end if;
  return iam.billing_enforce();
end $$;
-- Variantes pour la tâche serveur planifiée (service_role) : mois précédent / application des suspensions.
create or replace function public.billing_generate_job() returns integer
language sql security definer set search_path = public, pg_temp as $$
  select iam.billing_generate((date_trunc('month', now()) - interval '1 month')::date);
$$;
create or replace function public.billing_enforce_job() returns integer
language sql security definer set search_path = public, pg_temp as $$ select iam.billing_enforce(); $$;

-- Paiement enregistré par l'administration ; levée de la suspension décidée par la facturation si plus rien n'est dû.
create or replace function public.invoice_mark_paid(p_invoice uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.seller_invoices;
begin
  if auth.uid() is null or not iam.can_global('billing.manage') then raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  select * into i from public.seller_invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Facture introuvable' using errcode = 'P0002'; end if;
  if i.status <> 'issued' then raise exception 'Facture déjà réglée ou annulée' using errcode = '23514'; end if;
  update public.seller_invoices set status = 'paid', paid_at = now() where id = p_invoice;
  perform iam.audit('billing.invoice_paid', 'organization', i.organization_id, 'organization', i.organization_id, p_reason,
    jsonb_build_object('invoice', i.number));
  if exists (select 1 from public.billing_suspensions where organization_id = i.organization_id)
     and not exists (select 1 from public.seller_invoices where organization_id = i.organization_id and status = 'issued' and due_at < now()) then
    update public.organizations set status = 'validated' where id = i.organization_id and status = 'suspended';
    delete from public.billing_suspensions where organization_id = i.organization_id;
    perform iam.audit('billing.reactivated', 'organization', i.organization_id, 'organization', i.organization_id, p_reason, '{}'::jsonb);
  end if;
end $$;

revoke all on function iam.billing_generate(date), iam.billing_enforce() from public, anon, authenticated;
revoke all on function public.seller_contract_set(uuid, text, date, boolean), public.billing_generate(date), public.billing_enforce(),
  public.invoice_mark_paid(uuid, text), public.billing_generate_job(), public.billing_enforce_job() from public, anon;
grant execute on function public.seller_contract_set(uuid, text, date, boolean), public.billing_generate(date), public.billing_enforce(),
  public.invoice_mark_paid(uuid, text) to authenticated;
grant execute on function public.billing_generate_job(), public.billing_enforce_job() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mentouji-billing-generate', '0 3 1 * *', 'select public.billing_generate_job()');
    perform cron.schedule('mentouji-billing-enforce', '30 3 * * *', 'select public.billing_enforce_job()');
  end if;
end $$;
