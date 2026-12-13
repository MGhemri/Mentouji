-- Valeurs de facturation décidées par le propriétaire (11/12) : commission de 8 % sur les commandes livrées (pas de forfait),
-- facture émise le 1er du mois payable sous 15 jours, tolérance de 7 jours après l'échéance AVEC une relance avant suspension.
-- Les valeurs restent une règle versionnée modifiable au back-office (proposée en brouillon, double validation).
alter table public.seller_invoices add column reminded_at timestamptz;

-- Relance : une seule par facture, à l'échéance dépassée (message mis en file d'envoi, sans canal imposé).
create or replace function iam.billing_remind() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare i record; n integer := 0;
begin
  for i in select id, organization_id, number, due_at from public.seller_invoices
           where status = 'issued' and reminded_at is null and due_at < now() order by id for update loop
    update public.seller_invoices set reminded_at = now() where id = i.id;
    perform public.outbox_enqueue('billing.reminder',
      jsonb_build_object('invoice', i.number, 'organization_id', i.organization_id, 'due_at', i.due_at), 'billing.reminder:' || i.id);
    perform iam.audit('billing.reminded', 'organization', i.organization_id, 'organization', i.organization_id, null,
      jsonb_build_object('invoice', i.number));
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function iam.billing_enforce() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare rule public.config_rule_versions; grace integer; o record; n integer := 0;
begin
  perform iam.billing_remind();
  rule := public.config_resolve('billing.seller', now(), '{}'::jsonb);
  grace := (rule.params ->> 'suspend_after_days')::integer;
  if rule.id is null or grace is null or grace < 0 then
    raise exception 'Facturation non configurée' using errcode = '23514'; end if;
  for o in select distinct i.organization_id from public.seller_invoices i join public.organizations g on g.id = i.organization_id
           where i.status = 'issued' and i.reminded_at is not null and i.due_at + make_interval(days => grace) < now() and g.status = 'validated' order by 1 loop
    update public.organizations set status = 'suspended' where id = o.organization_id;
    insert into public.billing_suspensions (organization_id) values (o.organization_id) on conflict do nothing;
    perform iam.audit('billing.suspended', 'organization', o.organization_id, 'organization', o.organization_id,
      'facture mensuelle impayée', '{}'::jsonb);
    n := n + 1;
  end loop;
  return n;
end $$;


create or replace function public.config_propose_billing_defaults() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'Permission requise' using errcode = '42501'; end if;
  if exists (select 1 from public.config_rule_versions where rule_key = 'billing.seller') then return 0; end if;
  perform public.config_create_draft('billing.seller', 'global', null, 0, now(), null,
    '{"monthly_fee_cents":0,"commission_percent":8,"due_days":15,"suspend_after_days":7}'::jsonb,
    'Décision du propriétaire : 8 % sur les commandes livrées, payable sous 15 jours, tolérance de 7 jours avec relance');
  return 1;
end $$;
revoke all on function iam.billing_remind() from public, anon, authenticated;
revoke all on function public.config_propose_billing_defaults() from public, anon;
grant execute on function public.config_propose_billing_defaults() to authenticated;
