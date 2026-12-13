-- Réapprovisionnement (B2B-02) : remettre dans le panier les articles d'une commande passée de l'acheteur.
-- Chaque ligne repasse par cart_set_item : disponibilité, public visé, quantité minimale, conditionnement, règle mono-boutique
-- sont réappliqués aux conditions ACTUELLES. Une ligne refusée est signalée avec son motif, jamais ajustée en silence.
-- Les prix ne sont pas repris de la commande : ils sont recalculés au panier et au paiement.
create or replace function public.order_reorder(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); it record; added integer := 0; skipped jsonb := '[]'::jsonb;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  -- Deux reprises simultanées du même acheteur s'exécutent l'une après l'autre : sans cela, chacune lirait la même quantité
  -- au panier et la seconde écriture écraserait la première (cart_set_item écrit une quantité absolue).
  perform pg_advisory_xact_lock(hashtextextended('order_reorder:' || me::text, 0));
  if not exists (select 1 from public.orders where id = p_order and buyer_id = me) then
    raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  for it in select sku_id, sku_code, quantity from public.order_items where order_id = p_order order by sku_code loop
    begin
      -- Ajoute à la quantité déjà au panier. Un total au-delà de la borne de cart_set_item (999) est SIGNALÉ comme ligne non reprise,
      -- jamais tronqué : l'acheteur ne croit pas avoir réapprovisionné une quantité qu'il n'a pas.
      perform public.cart_set_item(it.sku_id, it.quantity + coalesce(
        (select c.quantity from public.cart_items c where c.buyer_id = me and c.sku_id = it.sku_id), 0));
      added := added + 1;
    exception when others then
      skipped := skipped || jsonb_build_array(jsonb_build_object('sku', it.sku_code, 'reason', sqlerrm));
    end;
  end loop;
  return jsonb_build_object('added', added, 'skipped', skipped);
end $$;
revoke all on function public.order_reorder(uuid) from public, anon;
grant execute on function public.order_reorder(uuid) to authenticated;
