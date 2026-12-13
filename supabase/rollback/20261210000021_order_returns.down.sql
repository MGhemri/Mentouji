-- Retour arrière de 20261210000021. La valeur d'enum 'returned' ne se retire pas ; les mouvements 'return' liés restent (journal immuable).
drop function if exists public.return_receive(uuid), public.return_decide(uuid, boolean, text), public.return_request(uuid, text);
drop table if exists public.order_returns;
drop type if exists public.return_status;
