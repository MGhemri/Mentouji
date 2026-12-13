-- Retour arrière de 20261210000005_rate_limit.sql (à exécuter par le propriétaire de la base, hors API).
-- Les compteurs sont éphémères : leur suppression ne perd aucune donnée métier.
drop function if exists public.rate_limit_hit(text, integer, integer);
drop table if exists private.rate_limit_counters;
-- Le schéma private est conservé s'il contient d'autres objets.
