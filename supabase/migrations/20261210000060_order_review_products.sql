-- Produits évaluables d'une commande LIVRÉE de l'acheteur, indépendamment de la visibilité actuelle du catalogue :
-- un produit archivé ou une boutique suspendue après la livraison reste évaluable (product_review_submit ne l'exige pas non plus).
create or replace function public.order_review_products(p_order uuid)
returns table (product_id uuid, name text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if not exists (select 1 from public.orders o where o.id = p_order and o.buyer_id = auth.uid() and o.status = 'delivered') then
    raise exception 'Commande introuvable ou non livrée' using errcode = 'P0002'; end if;
  return query
    select distinct on (s.product_id) s.product_id, i.product_name
      from public.order_items i join public.skus s on s.id = i.sku_id
     where i.order_id = p_order order by s.product_id, i.sku_code;
end $$;
revoke all on function public.order_review_products(uuid) from public, anon;
grant execute on function public.order_review_products(uuid) to authenticated;
