-- Limitation de débit partagée entre instances serveur : l'état vit en base (atomique), pas dans la mémoire d'un processus.
-- Fenêtre fixe, compteur par (clé, fenêtre). Appelable uniquement par le rôle serveur (service_role) : un client anon/authenticated
-- pourrait sinon gonfler le compteur d'une victime (déni de service ciblé).
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.rate_limit_counters (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
alter table private.rate_limit_counters enable row level security;
revoke all on private.rate_limit_counters from public, anon, authenticated;
create index if not exists rate_limit_counters_window_idx on private.rate_limit_counters (window_start);

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql security definer set search_path = pg_catalog, private, pg_temp as $$
declare
  w timestamptz;
  n integer;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 300 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'Paramètres de limitation invalides' using errcode = '22023';
  end if;
  w := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);
  insert into private.rate_limit_counters as c (key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = c.hits + 1
  returning c.hits into n;
  -- Purge opportuniste des fenêtres révolues (bornée) pour éviter la croissance sans cron.
  if random() < 0.01 then
    delete from private.rate_limit_counters where ctid in (
      select ctid from private.rate_limit_counters where window_start < now() - interval '1 day' limit 1000);
  end if;
  allowed := n <= p_limit;
  remaining := greatest(p_limit - n, 0);
  retry_after_seconds := case when allowed then 0
    else greatest(1, ceil(extract(epoch from (w + make_interval(secs => p_window_seconds) - clock_timestamp())))::integer) end;
  return next;
end $$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
