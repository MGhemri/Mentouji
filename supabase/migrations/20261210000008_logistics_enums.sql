-- Mentouji Logistics : nouvel acteur partenaire (D-A1, fondations E2, désactivé par drapeau jusqu'à qualification réelle).
-- Valeurs d'enum seules (une valeur ajoutée n'est utilisable que dans une migration ultérieure).
alter type public.org_type add value if not exists 'LOGISTICS';
alter type public.app_role add value if not exists 'LOGISTICS_OPERATOR';
