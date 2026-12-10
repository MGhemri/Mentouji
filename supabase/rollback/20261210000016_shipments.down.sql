-- Retour arrière de 20261210000016 ; order_set_status reste la version de 0016 : rejouer sa définition de 0014 si nécessaire.
drop function if exists public.shipment_set_status(uuid, public.shipment_status, text);
drop function if exists public.shipment_assign(uuid, uuid, text);
drop table if exists public.shipment_events, public.shipments;
drop function if exists iam.can_see_shipment(uuid);
drop type if exists public.shipment_status;
