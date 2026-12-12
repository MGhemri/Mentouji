-- Modes de paiement simplifiés (décision du propriétaire) : trois choix pour le producteur,
--   « à la livraison » (cod), « carte CIB / Edahabia » (card_cib + card_edahabia ensemble), « BaridiMob » (baridimob).
-- Le virement est retiré. Les choix valent pour la boutique (défaut) et peuvent être remplacés produit par produit ;
-- ils restent modifiables à tout moment. Les cartes restent SIMULÉES.

-- 1. Le virement n'est plus jamais proposé, même si une ligne ancienne existe.
create or replace function iam.method_allowed(p_product uuid, p_store uuid, p_method public.payment_method)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select p_method <> 'transfer' and case when exists (select 1 from public.product_payment_methods where product_id = p_product)
    then exists (select 1 from public.product_payment_methods where product_id = p_product and method = p_method and enabled)
    else exists (select 1 from public.store_payment_methods where store_id = p_store and method = p_method and enabled) end;
$$;

-- 2. Les anciens réglages unitaires refusent d'activer le virement (le contrôle de droit passe avant).
create or replace function public.store_payment_method_set(p_store uuid, p_method public.payment_method, p_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_on_store('store.manage', p_store) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_method = 'transfer' and p_enabled then
    raise exception 'Mode de paiement retiré' using errcode = '23514'; end if;
  insert into public.store_payment_methods (store_id, method, enabled, updated_by) values (p_store, p_method, p_enabled, auth.uid())
    on conflict (store_id, method) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  perform iam.audit('store.payment_method', 'store', p_store, 'organization',
    (select organization_id from public.stores where id = p_store), null,
    jsonb_build_object('method', p_method, 'enabled', p_enabled));
end $$;

create or replace function public.product_payment_method_set(p_product uuid, p_method public.payment_method, p_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare st uuid;
begin
  select store_id into st from public.products where id = p_product;
  if st is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_store('store.manage', st) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_method = 'transfer' and p_enabled then
    raise exception 'Mode de paiement retiré' using errcode = '23514'; end if;
  insert into public.product_payment_methods (product_id, method, enabled) values (p_product, p_method, p_enabled)
    on conflict (product_id, method) do update set enabled = excluded.enabled;
  perform iam.audit('product.payment_method', 'product', p_product, 'organization',
    (select organization_id from public.stores where id = st), null, jsonb_build_object('method', p_method, 'enabled', p_enabled));
end $$;

-- 3. Les trois choix en un seul appel atomique (boutique).
create or replace function public.store_payment_choices_set(p_store uuid, p_cod boolean, p_card boolean, p_baridimob boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_on_store('store.manage', p_store) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if not (coalesce(p_cod, false) or coalesce(p_card, false) or coalesce(p_baridimob, false)) then
    raise exception 'Au moins un mode de paiement est requis' using errcode = '23514'; end if;
  insert into public.store_payment_methods (store_id, method, enabled, updated_by)
  select p_store, m.method, m.enabled, auth.uid() from (values
    ('cod'::public.payment_method, coalesce(p_cod, false)),
    ('card_cib', coalesce(p_card, false)),
    ('card_edahabia', coalesce(p_card, false)),
    ('baridimob', coalesce(p_baridimob, false)),
    ('transfer', false)) as m(method, enabled)
  on conflict (store_id, method) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  perform iam.audit('store.payment_choices', 'store', p_store, 'organization',
    (select organization_id from public.stores where id = p_store), null,
    jsonb_build_object('cod', p_cod, 'card', p_card, 'baridimob', p_baridimob));
end $$;

-- 4. Les trois choix pour un produit ; « utiliser la boutique » supprime la surcharge (retour au défaut), donc réversible.
create or replace function public.product_payment_choices_set(p_product uuid, p_use_store boolean, p_cod boolean, p_card boolean, p_baridimob boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare st uuid;
begin
  select store_id into st from public.products where id = p_product;
  if st is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_store('store.manage', st) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  if coalesce(p_use_store, false) then
    delete from public.product_payment_methods where product_id = p_product;
  else
    if not (coalesce(p_cod, false) or coalesce(p_card, false) or coalesce(p_baridimob, false)) then
      raise exception 'Au moins un mode de paiement est requis' using errcode = '23514'; end if;
    insert into public.product_payment_methods (product_id, method, enabled)
    select p_product, m.method, m.enabled from (values
      ('cod'::public.payment_method, coalesce(p_cod, false)),
      ('card_cib', coalesce(p_card, false)),
      ('card_edahabia', coalesce(p_card, false)),
      ('baridimob', coalesce(p_baridimob, false)),
      ('transfer', false)) as m(method, enabled)
    on conflict (product_id, method) do update set enabled = excluded.enabled;
  end if;
  perform iam.audit('product.payment_choices', 'product', p_product, 'organization',
    (select organization_id from public.stores where id = st), null,
    jsonb_build_object('use_store', p_use_store, 'cod', p_cod, 'card', p_card, 'baridimob', p_baridimob));
end $$;

revoke all on function public.store_payment_choices_set(uuid, boolean, boolean, boolean),
  public.product_payment_choices_set(uuid, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.store_payment_choices_set(uuid, boolean, boolean, boolean),
  public.product_payment_choices_set(uuid, boolean, boolean, boolean, boolean) to authenticated;
