-- E3 : annulation de commande (acheteur avant préparation, vendeur avant expédition) avec remise en stock et remboursement simulé.
alter type public.order_status add value if not exists 'cancelled';
alter table public.inventory_movements drop constraint inventory_movements_kind_check;
alter table public.inventory_movements add constraint inventory_movements_kind_check
  check (kind in ('receipt', 'adjustment', 'consumption', 'return'));

-- Annulation : verrou de la commande, transition contrôlée, remise en stock dans le lot « RETOUR » (traçable), événement immuable, audit.
create or replace function public.order_cancel(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; org uuid; it record; lid uuid; is_buyer boolean; is_seller boolean;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  is_buyer := o.buyer_id = auth.uid();
  is_seller := iam.can_on_store('store.manage', o.store_id);
  if not (is_buyer or is_seller) then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  -- L'acheteur n'annule qu'avant préparation ; le vendeur tant que rien n'est expédié.
  if not ((o.status = 'paid_simulated') or (o.status = 'preparing' and is_seller)) then
    raise exception 'Annulation impossible au statut %', o.status using errcode = '23514'; end if;
  if exists (select 1 from public.shipments where order_id = p_order) then
    raise exception 'Une expédition est déjà affectée' using errcode = '23514'; end if;
  for it in select sku_id, quantity from public.order_items where order_id = p_order order by sku_id loop
    perform 1 from public.skus where id = it.sku_id for update;
    insert into public.stock_lots (sku_id, lot_code, quantity_on_hand) values (it.sku_id, 'RETOUR', 0)
    on conflict (sku_id, lot_code) do nothing;
    select id into lid from public.stock_lots where sku_id = it.sku_id and lot_code = 'RETOUR' for update;
    update public.stock_lots set quantity_on_hand = quantity_on_hand + it.quantity where id = lid;
    insert into public.inventory_movements (lot_id, delta, kind, reason, actor_id)
    values (lid, it.quantity, 'return', 'annulation commande ' || p_order, auth.uid());
  end loop;
  update public.orders set status = 'cancelled' where id = p_order;
  insert into public.order_events (order_id, status, actor_id, reason)
  values (p_order, 'cancelled', auth.uid(), p_reason || ' — remboursement simulé');
  select organization_id into org from public.stores where id = o.store_id;
  perform iam.audit('order.cancelled', 'order', p_order, 'organization', org, p_reason,
    jsonb_build_object('from', o.status, 'by', case when is_buyer then 'buyer' else 'seller' end));
end $$;
revoke all on function public.order_cancel(uuid, text) from public, anon;
grant execute on function public.order_cancel(uuid, text) to authenticated;
