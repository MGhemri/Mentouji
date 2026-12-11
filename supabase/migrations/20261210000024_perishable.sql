-- Produits périssables : indicateur par produit (choix du vendeur, audité). Un retour d'une commande contenant un périssable n'est
-- accepté que pour défaut constaté à la livraison ; le délai peut être raccourci par le paramètre `perishable_defect_window_days`
-- de la règle `orders.returns` (configuration versionnée, aucune valeur en dur). Valeurs à faire valider par l'avocat.
alter table public.products add column perishable boolean not null default false;

create or replace function public.product_set_perishable(p_product uuid, p_value boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare st uuid;
begin
  select store_id into st from public.products where id = p_product;
  if st is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_store('store.manage', st) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  update public.products set perishable = p_value where id = p_product;
  perform iam.audit('product.perishable', 'product', p_product, 'organization',
    (select organization_id from public.stores where id = st), null, jsonb_build_object('perishable', p_value));
end $$;
revoke all on function public.product_set_perishable(uuid, boolean) from public, anon;
grant execute on function public.product_set_perishable(uuid, boolean) to authenticated;

create or replace function public.return_request(p_order uuid, p_reason text, p_kind public.return_kind default 'change_of_mind')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; rule public.config_rule_versions; days integer; defect_days integer; delivered timestamptz;
        rid uuid; seg text; perish boolean;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.buyer_id <> auth.uid() then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if o.status <> 'delivered' then raise exception 'Retour possible seulement après livraison' using errcode = '23514'; end if;
  seg := case when exists (select 1 from public.quotes q where q.order_id = p_order) then 'b2b' else 'b2c' end;
  rule := public.config_resolve('orders.returns', now(), jsonb_build_object('segment', seg));
  days := (rule.params ->> 'window_days')::integer;
  if rule.id is null or days is null or days < 1 then
    raise exception 'Retours non configurés' using errcode = '23514'; end if;
  if rule.params ? 'allowed_kinds' and not (rule.params -> 'allowed_kinds') ? p_kind::text then
    raise exception 'Ce type de retour n''est pas accepté pour ce type de commande' using errcode = '23514'; end if;
  defect_days := (rule.params ->> 'defect_window_days')::integer;
  if p_kind in ('defect', 'not_as_described') and defect_days is not null then days := greatest(days, defect_days); end if;
  select coalesce(bool_or(p.perishable), false) into perish from public.order_items oi
    join public.skus k on k.id = oi.sku_id join public.products p on p.id = k.product_id where oi.order_id = p_order;
  if perish and p_kind <> 'defect' then
    raise exception 'Produit périssable : retour possible seulement pour défaut constaté à la livraison' using errcode = '23514'; end if;
  if perish and (rule.params ->> 'perishable_defect_window_days') is not null then
    days := (rule.params ->> 'perishable_defect_window_days')::integer; end if;
  select max(created_at) into delivered from public.order_events where order_id = p_order and status = 'delivered';
  if delivered is null or now() > delivered + make_interval(days => days) then
    raise exception 'Délai de retour dépassé' using errcode = '23514'; end if;
  insert into public.order_returns (order_id, requested_by, reason, kind) values (p_order, auth.uid(), p_reason, p_kind)
    returning id into rid;
  perform iam.audit('return.requested', 'order', p_order, 'organization',
    (select organization_id from public.stores where id = o.store_id), p_reason, jsonb_build_object('kind', p_kind, 'segment', seg, 'perishable', perish));
  return rid;
exception when unique_violation then
  raise exception 'Un retour existe déjà pour cette commande' using errcode = '23514';
end $$;
