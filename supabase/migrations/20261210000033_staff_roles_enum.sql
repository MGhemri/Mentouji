-- Rôles internes d'équipe (décision Neo, 11/12) : comptable, juriste, support client, modérateur catalogue.
-- Valeurs d'enum seules (une valeur ajoutée ne s'utilise pas dans la même transaction) ; droits en 0034.
alter type public.app_role add value if not exists 'COMPTABLE';
alter type public.app_role add value if not exists 'JURISTE';
alter type public.app_role add value if not exists 'SUPPORT';
alter type public.app_role add value if not exists 'MODERATEUR';
