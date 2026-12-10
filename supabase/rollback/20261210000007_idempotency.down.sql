-- Retour arrière de 20261210000007_idempotency.sql (données éphémères, 48 h).
drop function if exists public.idem_purge_expired();
drop function if exists public.idem_complete(text, text, jsonb);
drop function if exists public.idem_claim(text, text, text);
drop table if exists public.idempotency_keys;
