-- Issue #13 points 08 et 09.
-- 08 : registre des tâches planifiées (frappe de cron indépendante du mécanisme d'appel), journal d'exécution, verrou par tâche,
--      supervision (retard). Chaque tâche est idempotente ; une panne est journalisée et réessayée au tick suivant.
-- 09 : distinction événement (outbox) / tentative d'envoi / livraison constatée ; déduplication ; relance à échec borné
--      (reprise via l'outbox existante, dead-letter) ; une relance non envoyée n'est jamais présentée comme reçue.
--      Aucun envoi réel : seul un canal de test (désactivé par défaut) est fourni.

-- ============ 08. Tâches planifiées ============
create table public.scheduled_jobs (
  name text primary key check (name ~ '^[a-z][a-z0-9_]*$'),
  schedule text not null,
  description text not null,
  max_age_minutes integer not null check (max_age_minutes > 0),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.job_runs (
  id bigint generated always as identity primary key,
  job text not null references public.scheduled_jobs (name),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('running', 'ok', 'error', 'skipped')),
  processed integer,
  error text
);
create index job_runs_job_idx on public.job_runs (job, started_at desc);
alter table public.scheduled_jobs enable row level security;
alter table public.job_runs enable row level security;
revoke all on public.scheduled_jobs, public.job_runs from public, anon, authenticated;

insert into public.scheduled_jobs (name, schedule, description, max_age_minutes, enabled) values
  ('payment_expire', '*/15 * * * *', 'Annule les commandes dont la preuve de paiement est en retard et remet le stock', 60, true),
  ('billing_generate', '0 3 * * *', 'Émet les factures du mois écoulé (idempotent : rattrape un jour manqué)', 1560, true),
  ('billing_enforce', '30 3 * * *', 'Met en file les relances d''impayés puis suspend après tolérance et relance envoyée', 1560, true),
  ('notifications_test_dispatch', '*/10 * * * *', 'Consommateur du CANAL DE TEST (aucun envoi réel) ; désactivé par défaut', 60, false);
insert into public.iam_settings (key, int_value) values ('notifications_test_channel', 0) on conflict (key) do nothing;

-- Exécute une tâche enregistrée : un seul exécutant à la fois par tâche, résultat journalisé, erreurs capturées.
create or replace function public.job_run(p_name text) returns table (status text, processed integer, error text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare j public.scheduled_jobs; rid bigint; n integer;
begin
  select * into j from public.scheduled_jobs where name = p_name;
  if j.name is null then raise exception 'Tâche inconnue' using errcode = 'P0002'; end if;
  if not j.enabled then raise exception 'Tâche désactivée' using errcode = '23514'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('job:' || p_name, 0)) then
    insert into public.job_runs (job, finished_at, status) values (p_name, now(), 'skipped');
    return query select 'skipped'::text, 0, null::text;
    return;
  end if;
  insert into public.job_runs (job, status) values (p_name, 'running') returning id into rid;
  begin
    n := case p_name
      when 'payment_expire' then public.payment_expire_overdue()
      when 'billing_generate' then public.billing_generate_job()
      when 'billing_enforce' then public.billing_enforce_job()
      when 'notifications_test_dispatch' then public.notification_dispatch_test(100)
    end;
    update public.job_runs set status = 'ok', finished_at = now(), processed = coalesce(n, 0) where id = rid;
    return query select 'ok'::text, coalesce(n, 0), null::text;
  exception when others then
    update public.job_runs set status = 'error', finished_at = now(), error = left(sqlerrm, 500) where id = rid;
    return query select 'error'::text, 0, left(sqlerrm, 500);
  end;
end $$;

-- Supervision : dernière exécution, dernier succès, retard.
create or replace function public.jobs_status()
returns table (job text, schedule text, enabled boolean, last_run_at timestamptz, last_status text, last_ok_at timestamptz,
               last_error text, overdue boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_global('audit.read') then raise exception 'audit.read requis' using errcode = '42501'; end if;
  return query
    select s.name, s.schedule, s.enabled,
           (select r.started_at from public.job_runs r where r.job = s.name order by r.started_at desc, r.id desc limit 1),
           (select r.status from public.job_runs r where r.job = s.name order by r.started_at desc, r.id desc limit 1),
           (select max(r.finished_at) from public.job_runs r where r.job = s.name and r.status = 'ok'),
           (select r.error from public.job_runs r where r.job = s.name and r.status = 'error' order by r.started_at desc, r.id desc limit 1),
           s.enabled and coalesce((select max(r.finished_at) from public.job_runs r where r.job = s.name and r.status = 'ok'), s.created_at)
             < now() - make_interval(mins => s.max_age_minutes)
      from public.scheduled_jobs s order by s.name;
end $$;

-- Pose les planifications dans pg_cron quand l'extension est présente (sinon : 0, appel externe de job_run, voir docs).
create or replace function public.jobs_schedule() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare j record; n integer := 0; old text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return 0; end if;
  foreach old in array array['mentouji-expire-payments', 'mentouji-billing-generate', 'mentouji-billing-enforce'] loop
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using old;
  end loop;
  for j in select name, schedule, enabled from public.scheduled_jobs order by name loop
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'mentouji-' || j.name;
    if j.enabled then
      execute 'select cron.schedule($1, $2, $3)' using 'mentouji-' || j.name, j.schedule,
        format('select * from public.job_run(%L)', j.name);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ============ 09. Notifications ============
alter table public.seller_invoices
  add column reminder_event_id uuid references public.outbox_events (id),
  add column reminder_status text not null default 'none' check (reminder_status in ('none', 'queued', 'sent', 'delivered', 'failed')),
  add column reminder_delivered_at timestamptz;
create table public.notification_log (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.outbox_events (id),
  channel text not null check (channel ~ '^[a-z][a-z0-9_]*$'),
  outcome text not null check (outcome in ('accepted', 'delivered', 'failed')),
  attempt integer not null default 0,
  error text,
  created_at timestamptz not null default now()
);
create unique index notification_log_once on public.notification_log (event_id, channel, outcome) where outcome in ('accepted', 'delivered');
create index notification_log_event_idx on public.notification_log (event_id);
alter table public.notification_log enable row level security;
revoke all on public.notification_log from public, anon, authenticated;

-- Avant cette migration, `reminded_at` était posé à la MISE EN FILE de la relance : ce n'est pas une preuve d'envoi, et un
-- événement « traité » (done) ne prouve rien non plus sans canal réel (aucune trace dans notification_log avant cette migration).
-- On rattache donc chaque ancienne relance à son événement, mais AUCUNE n'est reprise comme « envoyée » : `reminded_at` est effacé,
-- et seule une confirmation enregistrée par notification_report (accepted/delivered) pourra l'autoriser de nouveau à fonder une suspension.
update public.seller_invoices i
   set reminder_event_id = e.id,
       reminder_status = case e.status when 'dead' then 'failed' else 'queued' end,
       reminded_at = null
  from public.outbox_events e
 where i.reminded_at is not null and i.status = 'issued' and e.dedupe_key = 'billing.reminder:' || i.id;
-- Une facture déjà réglée (ou annulée) n'a plus de relance à reprendre : elle n'est pas rattachée, son événement n'est pas rouvert.
update public.seller_invoices set reminded_at = null where reminded_at is not null and reminder_event_id is null;
-- Un événement « traité » sans aucune confirmation enregistrée est remis dans la file : sinon il ne pourrait plus être claimé,
-- et la relance resterait « en file » indéfiniment (billing_remind ignore les factures déjà rattachées à un événement).
update public.outbox_events e
   set status = 'pending', attempts = 0, next_attempt_at = now(), locked_until = null, finished_at = null
  from public.seller_invoices i
 where i.reminder_event_id = e.id and e.status = 'done' and i.reminder_status = 'queued' and i.status = 'issued'
   and not exists (select 1 from public.notification_log l where l.event_id = e.id and l.outcome in ('accepted', 'delivered'));

-- La relance est MISE EN FILE ici ; `reminded_at` n'est posé que lorsque l'envoi est constaté (voir notification_report).
create or replace function iam.billing_remind() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare i record; n integer := 0; eid uuid;
begin
  for i in select id, organization_id, number, due_at from public.seller_invoices
           where status = 'issued' and reminder_event_id is null and due_at < now() order by id for update loop
    eid := public.outbox_enqueue('billing.reminder',
      jsonb_build_object('invoice', i.number, 'organization_id', i.organization_id, 'due_at', i.due_at), 'billing.reminder:' || i.id);
    update public.seller_invoices set reminder_event_id = eid, reminder_status = 'queued' where id = i.id;
    perform iam.audit('billing.reminder_queued', 'organization', i.organization_id, 'organization', i.organization_id, null,
      jsonb_build_object('invoice', i.number));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Rapport du consommateur : 'accepted' (le canal a pris le message), 'delivered' (livraison constatée), 'failed'.
-- Retourne : 'recorded', 'duplicate', 'retry' ou 'dead'.
create or replace function public.notification_report(p_event uuid, p_channel text, p_outcome text, p_error text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.outbox_events; ins integer; st public.outbox_status;
begin
  if p_outcome not in ('accepted', 'delivered', 'failed') then raise exception 'Résultat invalide' using errcode = '22023'; end if;
  select * into e from public.outbox_events where id = p_event for update;
  if e.id is null then raise exception 'Événement introuvable' using errcode = 'P0002'; end if;
  if p_outcome = 'failed' then
    insert into public.notification_log (event_id, channel, outcome, attempt, error) values (p_event, p_channel, 'failed', e.attempts, left(p_error, 500));
    if e.status = 'processing' then perform public.outbox_fail(p_event, coalesce(p_error, 'échec')); end if;
    select status into st from public.outbox_events where id = p_event;
    if st = 'dead' then
      update public.seller_invoices set reminder_status = 'failed' where reminder_event_id = p_event and reminder_status in ('queued', 'failed');
      return 'dead';
    end if;
    return 'retry';
  end if;
  insert into public.notification_log (event_id, channel, outcome, attempt) values (p_event, p_channel, p_outcome, e.attempts)
  on conflict do nothing;
  get diagnostics ins = row_count;
  -- Un envoi confirmé ne doit jamais rester dans la file de reprise (échec puis confirmation tardive : l'événement est déjà « pending »),
  -- y compris quand le rapport est un doublon.
  update public.outbox_events set status = 'done', finished_at = now(), locked_until = null, last_error = null
    where id = p_event and status in ('pending', 'processing', 'dead');
  if ins = 0 then return 'duplicate'; end if;
  if p_outcome = 'delivered' then
    update public.seller_invoices set reminded_at = coalesce(reminded_at, now()), reminder_delivered_at = now(), reminder_status = 'delivered'
      where reminder_event_id = p_event;
  else
    update public.seller_invoices set reminded_at = coalesce(reminded_at, now()),
      reminder_status = case when reminder_status = 'delivered' then 'delivered' else 'sent' end
      where reminder_event_id = p_event;
  end if;
  return 'recorded';
end $$;

-- Reprise manuelle d'un événement mort (après correction du canal).
create or replace function public.notification_requeue(p_event uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.outbox_events set status = 'pending', attempts = 0, next_attempt_at = now(), locked_until = null, finished_at = null
    where id = p_event and status = 'dead';
  if not found then return false; end if;
  update public.seller_invoices set reminder_status = 'queued' where reminder_event_id = p_event and reminder_status = 'failed';
  return true;
end $$;

-- CANAL DE TEST : accepte les relances sans rien envoyer. Refuse de tourner tant que le réglage n'est pas activé.
create or replace function public.notification_dispatch_test(p_limit integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.outbox_events; n integer := 0;
begin
  if coalesce((select int_value from public.iam_settings where key = 'notifications_test_channel'), 0) <> 1 then
    raise exception 'Canal de test désactivé' using errcode = '23514'; end if;
  for e in select * from public.outbox_claim('billing.reminder', p_limit, 60) loop
    perform public.notification_report(e.id, 'test_log', 'accepted');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Supervision de la file : volumes par sujet et état, plus ancien en attente, relances d'impayés non envoyées.
create or replace function public.notifications_health()
returns table (topic text, status text, events integer, oldest_age_seconds integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_global('audit.read') then raise exception 'audit.read requis' using errcode = '42501'; end if;
  return query
    select o.topic, o.status::text, count(*)::integer, extract(epoch from now() - min(o.created_at))::integer
      from public.outbox_events o group by o.topic, o.status
    union all
    select 'billing.reminder_unsent', i.reminder_status, count(*)::integer, extract(epoch from now() - min(i.due_at))::integer
      from public.seller_invoices i where i.status = 'issued' and i.due_at < now() and i.reminder_status in ('none', 'queued', 'failed')
      group by i.reminder_status
    order by 1, 2;
end $$;

revoke all on function public.job_run(text), public.jobs_status(), public.jobs_schedule(),
  public.notification_report(uuid, text, text, text), public.notification_requeue(uuid), public.notification_dispatch_test(integer),
  public.notifications_health() from public, anon, authenticated;
grant execute on function public.job_run(text), public.jobs_schedule(), public.notification_report(uuid, text, text, text),
  public.notification_requeue(uuid), public.notification_dispatch_test(integer) to service_role;
grant execute on function public.jobs_status(), public.notifications_health() to authenticated;

select public.jobs_schedule();
