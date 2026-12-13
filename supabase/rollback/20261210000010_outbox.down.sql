-- Retour arrière de 20261210000010_outbox.sql. ATTENTION : supprime les événements en attente (exporter avant).
drop function if exists public.outbox_fail(uuid, text);
drop function if exists public.outbox_complete(uuid);
drop function if exists public.outbox_claim(text, integer, integer);
drop function if exists public.outbox_enqueue(text, jsonb, text);
drop table if exists public.outbox_events;
drop type if exists public.outbox_status;
