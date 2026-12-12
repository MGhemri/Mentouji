-- Retour arrière de 20261210000017 ; cart_set_item et checkout_simulated restent les versions de 0017 : rejouer celles de 0014 si nécessaire.
drop function if exists public.sku_set_rules(uuid, integer, integer, jsonb);
drop function if exists iam.b2b_quantity_error(uuid, integer);
drop function if exists iam.unit_price_cents(uuid, integer);
drop table if exists public.sku_price_tiers;
alter table public.skus drop column if exists pack_size, drop column if exists moq;
