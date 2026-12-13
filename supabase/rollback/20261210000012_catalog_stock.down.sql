-- Retour arrière de 20261210000012_catalog_stock.sql. ATTENTION : supprime catalogue, stock et réservations (exporter avant).
drop function if exists public.stock_expire_due();
drop function if exists public.stock_consume(uuid);
drop function if exists public.stock_release(uuid);
drop function if exists public.stock_reserve(uuid, integer);
drop function if exists public.stock_adjust(uuid, text, integer, date, text);
drop function if exists public.product_set_status(uuid, public.product_status, text);
drop function if exists public.sku_upsert(uuid, text, text, integer, bigint, public.offer_audience);
drop function if exists public.product_create(uuid, uuid, text, text, text, text, text);
drop function if exists public.category_upsert(text, uuid, text, text, boolean, text);
drop table if exists public.stock_reservations, public.inventory_movements, public.stock_lots, public.skus, public.products, public.categories;
drop function if exists iam.available_stock(uuid);
drop function if exists iam.audience_allows(public.offer_audience);
drop function if exists iam.product_public(uuid);
drop function if exists iam.buyer_kind();
drop type if exists public.reservation_status, public.offer_audience, public.product_status;
