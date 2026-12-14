-- Réapprovisionnement (B2B-02) : remettre dans le panier les articles d'une commande passée de l'acheteur.
-- Chaque ligne repasse par cart_set_item : disponibilité, public visé, quantité minimale, conditionnement, règle mono-boutique
-- sont réappliqués aux conditions ACTUELLES. Une ligne refusée est signalée avec son motif, jamais ajustée en silence.
-- Les prix ne sont pas repris de la commande : ils sont recalculés au panier et au paiement.
-- cart_set_item : définition inchangée (20261210000018) sauf le verrou par acheteur ci-dessous, partagé avec order_reorder.
create or replace function public.cart_set_item(p_sku uuid, p_quantity integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); k public.skus; st uuid; msg text;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  -- Toutes les écritures du panier d'un acheteur passent l'une après l'autre (même verrou que order_reorder).
  perform pg_advisory_xact_lock(hashtextextended('cart:' || me::text, 0));
  if p_quantity is null or p_quantity < 0 or p_quantity > 999 then raise exception 'Quantité invalide' using errcode = '23514'; end if;
  if p_quantity = 0 then delete from public.cart_items where buyer_id = me and sku_id = p_sku; return; end if;
  select * into k from public.skus where id = p_sku;
  if k.id is null or not iam.product_public(k.product_id) or not iam.audience_allows(k.audience) then
    raise exception 'Article indisponible' using errcode = 'P0002'; end if;
  select store_id into st from public.products where id = k.product_id;
  msg := iam.b2b_quantity_error(p_sku, p_quantity);
  if msg is not null then raise exception '%', msg using errcode = '23514'; end if;
  if not public.feature_enabled('logistics.multi_store.' || case when iam.buyer_kind() = 'business' then 'b2b' else 'b2c' end) and exists (
       select 1 from public.cart_items c join public.skus s on s.id = c.sku_id join public.products p on p.id = s.product_id
       where c.buyer_id = me and c.sku_id <> p_sku and p.store_id <> st) then
    raise exception 'Panier mono-boutique : videz le panier ou terminez la commande en cours' using errcode = '23514'; end if;
  insert into public.cart_items (buyer_id, sku_id, quantity) values (me, p_sku, p_quantity)
  on conflict (buyer_id, sku_id) do update set quantity = excluded.quantity, updated_at = now();
end $$;

create or replace function public.order_reorder(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); it record; added integer := 0; skipped jsonb := '[]'::jsonb;
begin
  if me is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  -- Les écritures du panier d'un même acheteur (autres reprises, ajouts manuels : cart_set_item prend le même verrou) s'exécutent
  -- l'une après l'autre : sans cela, chacune lirait la même quantité et la seconde écriture écraserait la première
  -- (cart_set_item écrit une quantité absolue).
  perform pg_advisory_xact_lock(hashtextextended('cart:' || me::text, 0));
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
