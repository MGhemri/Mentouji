-- Retour arrière de 20261210000014 (perte des paniers, adresses et commandes de test).
drop function if exists public.order_set_status(uuid, public.order_status, text);
drop function if exists public.checkout_simulated(uuid, text);
drop function if exists public.cart_set_item(uuid, integer);
drop function if exists public.address_upsert(text, text, text, text, text);
drop table if exists public.order_events, public.order_items, public.orders, public.cart_items, public.buyer_addresses;
drop type if exists public.order_status;
