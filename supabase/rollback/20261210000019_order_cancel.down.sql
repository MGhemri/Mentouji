-- Retour arrière de 20261210000019. Une valeur d'enum ne se retire pas : 'cancelled' reste déclarée mais inutilisée.
drop function if exists public.order_cancel(uuid, text);
delete from public.inventory_movements where kind = 'return';
alter table public.inventory_movements drop constraint inventory_movements_kind_check;
alter table public.inventory_movements add constraint inventory_movements_kind_check
  check (kind in ('receipt', 'adjustment', 'consumption'));
