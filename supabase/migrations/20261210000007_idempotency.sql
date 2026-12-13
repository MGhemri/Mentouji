-- E2.0 : idempotence des opérations sensibles (ARCHITECTURE.md : « clé liée à acteur et empreinte requête »).
-- Usage dans UNE transaction : idem_claim -> si 'new' exécuter l'opération -> idem_complete.
-- Si la transaction échoue, la réservation de clé disparaît avec elle (aucune clé orpheline bloquante).
create table public.idempotency_keys (
  actor_id uuid not null references public.profiles (id) on delete cascade,
  operation text not null check (operation ~ '^[a-z][a-z0-9_.]*$'),
  idem_key text not null check (length(idem_key) between 8 and 128),
  fingerprint text not null check (length(fingerprint) between 8 and 128),
  response jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  primary key (actor_id, operation, idem_key)
);
alter table public.idempotency_keys enable row level security;
-- Aucune politique ni droit : accès uniquement par les fonctions ci-dessous.

create or replace function public.idem_claim(p_operation text, p_key text, p_fingerprint text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.idempotency_keys; me uuid := auth.uid();
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  delete from public.idempotency_keys where actor_id = me and operation = p_operation and idem_key = p_key and expires_at < now();
  insert into public.idempotency_keys (actor_id, operation, idem_key, fingerprint)
  values (me, p_operation, p_key, p_fingerprint) on conflict do nothing;
  if found then return jsonb_build_object('state', 'new'); end if;
  -- Une transaction concurrente non validée fait attendre ici jusqu'à son issue.
  select * into r from public.idempotency_keys where actor_id = me and operation = p_operation and idem_key = p_key;
  if r.fingerprint <> p_fingerprint then
    raise exception 'Clé d''idempotence réutilisée avec une requête différente' using errcode = '23505'; end if;
  return jsonb_build_object('state', 'replay', 'response', r.response);
end $$;

create or replace function public.idem_complete(p_operation text, p_key text, p_response jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.idempotency_keys set response = p_response
  where actor_id = auth.uid() and operation = p_operation and idem_key = p_key and response is null;
  if not found then raise exception 'Clé non réservée' using errcode = 'P0002'; end if;
end $$;

create or replace function public.idem_purge_expired() returns integer
language sql security definer set search_path = public, pg_temp as $$
  with d as (delete from public.idempotency_keys where expires_at < now() returning 1) select count(*)::integer from d;
$$;

revoke all on function public.idem_claim(text, text, text), public.idem_complete(text, text, jsonb),
  public.idem_purge_expired() from public, anon, authenticated;
grant execute on function public.idem_claim(text, text, text), public.idem_complete(text, text, jsonb) to authenticated;
grant execute on function public.idem_purge_expired() to service_role;
