-- Retour arrière de 20261210000018 ; cart_set_item reste la version de 0018 (drapeaux logistics.multi_store.*).
drop function if exists public.quote_accept(uuid, integer, uuid, text);
drop function if exists public.quote_decline(uuid);
drop function if exists public.quote_send(uuid, jsonb, timestamptz);
drop function if exists public.quote_request(uuid, uuid, jsonb);
drop table if exists public.quote_versions, public.quotes;
drop type if exists public.quote_status;
delete from public.role_permissions where permission in ('quote.request', 'quote.respond');
delete from public.permissions where key in ('quote.request', 'quote.respond');
