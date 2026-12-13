-- Issue #13 point 07 : la limitation de débit passe d'une fenêtre fixe (rafale possible jusqu'à 2× la limite à la
-- frontière de deux fenêtres) à une fenêtre glissante « à compteurs pondérés » : la fenêtre précédente compte au
-- prorata du temps qui reste. Même signature, même droit d'exécution (service_role seul), même table.
-- Atomicité : un verrou consultatif de transaction par clé sérialise les appels concurrents d'une même clé ;
-- seules les requêtes autorisées sont comptées (un attaquant qui insiste ne prolonge donc pas son propre blocage
-- indéfiniment, et ne gonfle pas le compteur).
create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql security definer set search_path = pg_catalog, private, pg_temp as $$
declare
  now_s double precision;
  w timestamptz;
  elapsed double precision;
  cur integer := 0;
  prev integer := 0;
  weighted double precision;
  used double precision;
  wait_s double precision;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 300 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'Paramètres de limitation invalides' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rate_limit:' || p_key, 0));
  now_s := extract(epoch from clock_timestamp());
  w := to_timestamp(floor(now_s / p_window_seconds) * p_window_seconds);
  elapsed := now_s - extract(epoch from w);
  select c.hits into cur from private.rate_limit_counters c where c.key = p_key and c.window_start = w;
  cur := coalesce(cur, 0);
  select c.hits into prev from private.rate_limit_counters c
    where c.key = p_key and c.window_start = w - make_interval(secs => p_window_seconds);
  prev := coalesce(prev, 0);
  weighted := prev * greatest(p_window_seconds - elapsed, 0) / p_window_seconds;
  used := weighted + cur;
  if used + 1 <= p_limit then
    insert into private.rate_limit_counters as c (key, window_start, hits) values (p_key, w, 1)
    on conflict (key, window_start) do update set hits = c.hits + 1;
    allowed := true;
    remaining := greatest(floor(p_limit - used - 1)::integer, 0);
    retry_after_seconds := 0;
  else
    allowed := false;
    remaining := 0;
    if prev > 0 and cur + 1 <= p_limit then
      wait_s := (used + 1 - p_limit) * p_window_seconds / prev;   -- temps pour que la fenêtre précédente s'allège assez
    else
      wait_s := p_window_seconds - elapsed;                         -- il faut attendre la fin de la fenêtre courante
    end if;
    retry_after_seconds := greatest(1, ceil(wait_s))::integer;
  end if;
  -- Purge opportuniste des fenêtres révolues (bornée) pour éviter la croissance sans cron.
  if random() < 0.01 then
    delete from private.rate_limit_counters where ctid in (
      select ctid from private.rate_limit_counters where window_start < now() - interval '1 day' limit 1000);
  end if;
  return next;
end $$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
