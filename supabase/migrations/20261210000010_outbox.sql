-- Outbox transactionnelle (ARCHITECTURE.md : notifications et intégrations, retries bornés, dead-letter).
-- L'événement est inséré dans la MÊME transaction que le changement métier ; un travailleur (service_role) le consomme
-- avec un bail : au plus un travailleur par événement, reprise automatique après expiration, dead-letter après N essais.
create type public.outbox_status as enum ('pending', 'processing', 'done', 'dead');
create table public.outbox_events (
  id uuid primary key default gen_random_uuid(),
  topic text not null check (topic ~ '^[a-z][a-z0-9_.]*$'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  dedupe_key text unique,
  status public.outbox_status not null default 'pending',
  attempts integer not null default 0,
  max_attempts integer not null default 6 check (max_attempts between 1 and 20),
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index outbox_due on public.outbox_events (next_attempt_at) where status in ('pending', 'processing');
alter table public.outbox_events enable row level security;
-- Aucune politique : accès exclusif des fonctions ci-dessous.

create or replace function public.outbox_enqueue(p_topic text, p_payload jsonb, p_dedupe_key text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare eid uuid;
begin
  insert into public.outbox_events (topic, payload, dedupe_key) values (p_topic, p_payload, p_dedupe_key)
  on conflict (dedupe_key) do nothing returning id into eid;
  if eid is null then select id into eid from public.outbox_events where dedupe_key = p_dedupe_key; end if;
  return eid;
end $$;

create or replace function public.outbox_claim(p_topic text, p_limit integer, p_lease_seconds integer)
returns setof public.outbox_events language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  with due as (
    select id from public.outbox_events
    where (p_topic is null or topic = p_topic)
      and ((status = 'pending' and next_attempt_at <= now()) or (status = 'processing' and locked_until < now()))
    order by next_attempt_at, created_at
    limit greatest(p_limit, 1) for update skip locked)
  update public.outbox_events e
     set status = 'processing', attempts = e.attempts + 1, locked_until = now() + make_interval(secs => p_lease_seconds)
    from due where e.id = due.id returning e.*;
end $$;

create or replace function public.outbox_complete(p_id uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.outbox_events set status = 'done', finished_at = now(), locked_until = null, last_error = null
  where id = p_id and status = 'processing';
$$;

-- Échec : nouvel essai avec recul exponentiel borné (30 s × 2^essai, max 1 h) ; dead-letter au-delà de max_attempts.
create or replace function public.outbox_fail(p_id uuid, p_error text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.outbox_events set
    status = case when attempts >= max_attempts then 'dead'::public.outbox_status else 'pending'::public.outbox_status end,
    next_attempt_at = now() + make_interval(secs => least(3600, 30 * power(2, attempts)::integer)),
    locked_until = null, last_error = left(p_error, 500),
    finished_at = case when attempts >= max_attempts then now() end
  where id = p_id and status = 'processing';
$$;

revoke all on function public.outbox_enqueue(text, jsonb, text), public.outbox_claim(text, integer, integer),
  public.outbox_complete(uuid), public.outbox_fail(uuid, text) from public, anon, authenticated;
grant execute on function public.outbox_enqueue(text, jsonb, text), public.outbox_claim(text, integer, integer),
  public.outbox_complete(uuid), public.outbox_fail(uuid, text) to service_role;
