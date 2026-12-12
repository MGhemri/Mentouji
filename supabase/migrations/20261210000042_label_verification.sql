-- Vérification des labels et badge « producteur vérifié » (décision Mentouji, journalisée) ; contrôle des photos à l'envoi côté base,
-- activé par le réglage `product_photos_enforced` (1 = actif ; 0 par défaut pour les environnements de démonstration et de test).
insert into public.iam_settings (key, int_value) values ('product_photos_enforced', 0) on conflict (key) do nothing;
alter table public.store_profiles add column producer_verified boolean not null default false;

create or replace function public.store_verify(p_store uuid, p_labels boolean, p_producer boolean, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sp public.store_profiles; org uuid;
begin
  if not iam.can_global('catalog.moderate') then raise exception 'catalog.moderate requis' using errcode = '42501'; end if;
  select * into sp from public.store_profiles where store_id = p_store for update;
  if sp.store_id is null then raise exception 'Profil de boutique introuvable' using errcode = 'P0002'; end if;
  if p_labels and coalesce(array_length(sp.labels, 1), 0) = 0 then raise exception 'Aucun label à vérifier' using errcode = '23514'; end if;
  if (not p_labels or not p_producer) and (sp.labels_verified or sp.producer_verified) and (p_reason is null or length(btrim(p_reason)) = 0) then
    raise exception 'Motif obligatoire pour retirer une vérification' using errcode = '23514'; end if;
  if p_producer and not exists (select 1 from public.stores s where s.id = p_store and iam.org_validated(s.organization_id)) then
    raise exception 'Organisation non validée' using errcode = '23514'; end if;
  update public.store_profiles set labels_verified = p_labels, producer_verified = p_producer where store_id = p_store;
  select organization_id into org from public.stores where id = p_store;
  perform iam.audit('store.verified', 'store', p_store, 'organization', org, p_reason,
    jsonb_build_object('labels', p_labels, 'producer', p_producer));
end $$;
revoke all on function public.store_verify(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.store_verify(uuid, boolean, boolean, text) to authenticated;

create or replace function public.product_set_status(p_product uuid, p_to public.product_status, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.products; org uuid; ok boolean := false;
begin
  select * into pr from public.products where id = p_product for update;
  if pr.id is null then raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  select organization_id into org from public.stores where id = pr.store_id;
  if pr.status in ('draft', 'rejected') and p_to = 'submitted' then
    if not iam.can_on_store('store.manage', pr.store_id) or not iam.org_validated(org) then
      raise exception 'Organisation validée et store.manage requis' using errcode = '42501'; end if;
    if not exists (select 1 from public.skus where product_id = p_product) then
      raise exception 'Au moins un SKU est requis' using errcode = '23514'; end if;
    if coalesce((select int_value from public.iam_settings where key = 'product_photos_enforced'), 0) = 1
       and not public.product_photos_ok(p_product) then
      raise exception 'Photos insuffisantes (minimum dont l''étiquette)' using errcode = '23514'; end if;
    ok := true;
  elsif pr.status = 'submitted' and p_to in ('active', 'rejected') then
    if not (iam.can_on_store('store.moderate', pr.store_id) or iam.can_global('catalog.moderate')) then raise exception 'store.moderate requis' using errcode = '42501'; end if;
    if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
    ok := true;
  elsif pr.status = 'active' and p_to = 'archived' then
    if not (iam.can_on_store('store.manage', pr.store_id) or (iam.can_on_store('store.moderate', pr.store_id) or iam.can_global('catalog.moderate'))) then
      raise exception 'Droit requis' using errcode = '42501'; end if;
    ok := true;
  end if;
  if not ok then raise exception 'Transition % -> % interdite', pr.status, p_to using errcode = '23514'; end if;
  update public.products set status = p_to, moderation_reason = case when p_to in ('active', 'rejected') then p_reason else moderation_reason end where id = p_product;
  perform iam.audit('catalog.product_status', 'product', p_product, 'organization', org, p_reason,
    jsonb_build_object('from', pr.status, 'to', p_to));
end $$;
