-- DONNÉES DE TEST FICTIVES POUR LA PRÉPRODUCTION UNIQUEMENT (dev.mentouji.com). NE JAMAIS EXÉCUTER EN PRODUCTION.
-- Lancé par scripts/seed-staging.mjs (qui crée d'abord les comptes de test dans le service d'authentification et refuse toute
-- cible hors préproduction). Idempotent : rejouable sans doublon, y compris après une remise à zéro de la base.
-- Tout est marqué « fictif ». Les montants (prix, frais de livraison) sont des valeurs de test arbitraires, sans valeur commerciale :
-- les vrais prix et frais sont fixés par les vendeurs et le gestionnaire dans l'application.
-- Les insertions directes se font en mode « replica » (sans déclencheurs), comme les préparations des tests de bout en bout :
-- les valeurs fournies respectent donc elles-mêmes les contraintes (référentiel géographique, statuts).
begin;
set local session_replication_role = replica;

do $seed$
declare
  v1 uuid; v2 uuid; ach uuid; biz uuid;
  org uuid;
begin
  select id into v1 from auth.users where email = 'vendeur1-fictif@example.test';
  select id into v2 from auth.users where email = 'vendeur2-fictif@example.test';
  select id into ach from auth.users where email = 'acheteur-fictif@example.test';
  select id into biz from auth.users where email = 'entreprise-fictif@example.test';
  if v1 is null or v2 is null or ach is null or biz is null then
    raise exception 'Comptes de test absents : lancer scripts/seed-staging.mjs (il les crée avant ce fichier)';
  end if;

  insert into public.categories (id, slug, name_fr, name_ar, active) values ('a0000000-0000-4000-8000-000000000001', 'miels', 'Miels (fictif)', 'عسل', true)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, active = true;
  insert into public.categories (id, slug, name_fr, name_ar, active) values ('a0000000-0000-4000-8000-000000000002', 'huiles-olive', 'Huiles d''olive (fictif)', 'زيت الزيتون', true)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, active = true;
  insert into public.categories (id, slug, name_fr, name_ar, active) values ('a0000000-0000-4000-8000-000000000003', 'dattes', 'Dattes (fictif)', 'تمور', true)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, active = true;
  insert into public.categories (id, slug, name_fr, name_ar, active) values ('a0000000-0000-4000-8000-000000000004', 'epices', 'Épices et condiments (fictif)', 'توابل وتوابل حارة', true)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, active = true;

  -- Olea Kabylie (fictif)
  insert into public.organizations (id, type, name, status) values ('b0000000-0000-4000-8000-000000000001', 'SELLER', 'Coopérative Olea Kabylie (fictif)', 'validated')
    on conflict (id) do update set name = excluded.name, status = 'validated';
  insert into public.memberships (user_id, organization_id, status, is_owner)
    values (v1, 'b0000000-0000-4000-8000-000000000001', 'active', true) on conflict (user_id, organization_id) do update set status = 'active', revoked_at = null, is_owner = true;
  insert into public.role_assignments (user_id, role, scope_type, scope_id)
    select v1, 'SELLER', 'organization', 'b0000000-0000-4000-8000-000000000001' where not exists (select 1 from public.role_assignments where user_id = v1 and role = 'SELLER' and scope_id = 'b0000000-0000-4000-8000-000000000001' and revoked_at is null);
  insert into public.stores (id, organization_id, name, status) values ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Olea Kabylie (fictif)', 'active')
    on conflict (id) do update set name = excluded.name, status = 'active';
  insert into public.store_profiles (store_id, tagline_fr, tagline_ar, story_fr, story_ar, wilaya, commune, organic, lead_time_days, delivery_wilayas, labels)
    values ('c0000000-0000-4000-8000-000000000001', 'Huile d''olive de Kabylie, pressée à froid', 'زيت زيتون من القبائل معصور على البارد', 'Boutique fictive de test : une coopérative d''oléiculteurs de Tizi Ouzou.', 'متجر تجريبي وهمي: تعاونية لمنتجي الزيتون في تيزي وزو.',
      (select name_fr from public.wilayas where code = '15'),
      (select name_fr from public.communes where wilaya_code = '15' order by name_fr limit 1),
      true, 3, array['16','15','06','31','25','19','13','07','47'], '{}')
    on conflict (store_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, story_fr = excluded.story_fr, story_ar = excluded.story_ar,
      wilaya = excluded.wilaya, commune = excluded.commune, organic = excluded.organic, lead_time_days = excluded.lead_time_days, delivery_wilayas = excluded.delivery_wilayas;
  insert into public.store_payment_methods (store_id, method, enabled) values ('c0000000-0000-4000-8000-000000000001', 'cod', true), ('c0000000-0000-4000-8000-000000000001', 'baridimob', true)
    on conflict (store_id, method) do update set enabled = true;
  -- Miellerie des Babors (fictif)
  insert into public.organizations (id, type, name, status) values ('b0000000-0000-4000-8000-000000000002', 'SELLER', 'Miellerie des Babors (fictif)', 'validated')
    on conflict (id) do update set name = excluded.name, status = 'validated';
  insert into public.memberships (user_id, organization_id, status, is_owner)
    values (v1, 'b0000000-0000-4000-8000-000000000002', 'active', true) on conflict (user_id, organization_id) do update set status = 'active', revoked_at = null, is_owner = true;
  insert into public.role_assignments (user_id, role, scope_type, scope_id)
    select v1, 'SELLER', 'organization', 'b0000000-0000-4000-8000-000000000002' where not exists (select 1 from public.role_assignments where user_id = v1 and role = 'SELLER' and scope_id = 'b0000000-0000-4000-8000-000000000002' and revoked_at is null);
  insert into public.stores (id, organization_id, name, status) values ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Miellerie des Babors (fictif)', 'active')
    on conflict (id) do update set name = excluded.name, status = 'active';
  insert into public.store_profiles (store_id, tagline_fr, tagline_ar, story_fr, story_ar, wilaya, commune, organic, lead_time_days, delivery_wilayas, labels)
    values ('c0000000-0000-4000-8000-000000000002', 'Miels de montagne des Babors', 'عسل جبال البيبان', 'Boutique fictive de test : un apiculteur de la région de Béjaïa.', 'متجر تجريبي وهمي: نحّال من منطقة بجاية.',
      (select name_fr from public.wilayas where code = '06'),
      (select name_fr from public.communes where wilaya_code = '06' order by name_fr limit 1),
      true, 4, array['16','15','06','31','25','19','13','07','47'], '{}')
    on conflict (store_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, story_fr = excluded.story_fr, story_ar = excluded.story_ar,
      wilaya = excluded.wilaya, commune = excluded.commune, organic = excluded.organic, lead_time_days = excluded.lead_time_days, delivery_wilayas = excluded.delivery_wilayas;
  insert into public.store_payment_methods (store_id, method, enabled) values ('c0000000-0000-4000-8000-000000000002', 'cod', true), ('c0000000-0000-4000-8000-000000000002', 'baridimob', true)
    on conflict (store_id, method) do update set enabled = true;
  -- Palmeraie de Tolga (fictif)
  insert into public.organizations (id, type, name, status) values ('b0000000-0000-4000-8000-000000000003', 'SELLER', 'Palmeraie de Tolga (fictif)', 'validated')
    on conflict (id) do update set name = excluded.name, status = 'validated';
  insert into public.memberships (user_id, organization_id, status, is_owner)
    values (v2, 'b0000000-0000-4000-8000-000000000003', 'active', true) on conflict (user_id, organization_id) do update set status = 'active', revoked_at = null, is_owner = true;
  insert into public.role_assignments (user_id, role, scope_type, scope_id)
    select v2, 'SELLER', 'organization', 'b0000000-0000-4000-8000-000000000003' where not exists (select 1 from public.role_assignments where user_id = v2 and role = 'SELLER' and scope_id = 'b0000000-0000-4000-8000-000000000003' and revoked_at is null);
  insert into public.stores (id, organization_id, name, status) values ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 'Palmeraie de Tolga (fictif)', 'active')
    on conflict (id) do update set name = excluded.name, status = 'active';
  insert into public.store_profiles (store_id, tagline_fr, tagline_ar, story_fr, story_ar, wilaya, commune, organic, lead_time_days, delivery_wilayas, labels)
    values ('c0000000-0000-4000-8000-000000000003', 'Dattes Deglet Nour des Ziban', 'دقلة نور من الزيبان', 'Boutique fictive de test : une palmeraie de la wilaya de Biskra.', 'متجر تجريبي وهمي: واحة نخيل في ولاية بسكرة.',
      (select name_fr from public.wilayas where code = '07'),
      (select name_fr from public.communes where wilaya_code = '07' order by name_fr limit 1),
      false, 5, array['16','15','06','31','25','19','13','07','47'], '{}')
    on conflict (store_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, story_fr = excluded.story_fr, story_ar = excluded.story_ar,
      wilaya = excluded.wilaya, commune = excluded.commune, organic = excluded.organic, lead_time_days = excluded.lead_time_days, delivery_wilayas = excluded.delivery_wilayas;
  insert into public.store_payment_methods (store_id, method, enabled) values ('c0000000-0000-4000-8000-000000000003', 'cod', true), ('c0000000-0000-4000-8000-000000000003', 'baridimob', true)
    on conflict (store_id, method) do update set enabled = true;
  -- Épices du M'zab (fictif)
  insert into public.organizations (id, type, name, status) values ('b0000000-0000-4000-8000-000000000004', 'SELLER', 'Épices du M''zab (fictif)', 'validated')
    on conflict (id) do update set name = excluded.name, status = 'validated';
  insert into public.memberships (user_id, organization_id, status, is_owner)
    values (v2, 'b0000000-0000-4000-8000-000000000004', 'active', true) on conflict (user_id, organization_id) do update set status = 'active', revoked_at = null, is_owner = true;
  insert into public.role_assignments (user_id, role, scope_type, scope_id)
    select v2, 'SELLER', 'organization', 'b0000000-0000-4000-8000-000000000004' where not exists (select 1 from public.role_assignments where user_id = v2 and role = 'SELLER' and scope_id = 'b0000000-0000-4000-8000-000000000004' and revoked_at is null);
  insert into public.stores (id, organization_id, name, status) values ('c0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004', 'Épices du M''zab (fictif)', 'active')
    on conflict (id) do update set name = excluded.name, status = 'active';
  insert into public.store_profiles (store_id, tagline_fr, tagline_ar, story_fr, story_ar, wilaya, commune, organic, lead_time_days, delivery_wilayas, labels)
    values ('c0000000-0000-4000-8000-000000000004', 'Épices et condiments de Ghardaïa', 'توابل وحارّات من غرداية', 'Boutique fictive de test : un atelier d''épices de la vallée du M''zab.', 'متجر تجريبي وهمي: ورشة توابل من وادي مزاب.',
      (select name_fr from public.wilayas where code = '47'),
      (select name_fr from public.communes where wilaya_code = '47' order by name_fr limit 1),
      false, 5, array['16','15','06','31','25','19','13','07','47'], '{}')
    on conflict (store_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, story_fr = excluded.story_fr, story_ar = excluded.story_ar,
      wilaya = excluded.wilaya, commune = excluded.commune, organic = excluded.organic, lead_time_days = excluded.lead_time_days, delivery_wilayas = excluded.delivery_wilayas;
  insert into public.store_payment_methods (store_id, method, enabled) values ('c0000000-0000-4000-8000-000000000004', 'cod', true), ('c0000000-0000-4000-8000-000000000004', 'baridimob', true)
    on conflict (store_id, method) do update set enabled = true;

  -- Frais de livraison de test (public et Business) pour chaque boutique vers les principales wilayas.
  insert into public.delivery_prices (owner_kind, owner_id, wilaya_code, audience, fee_cents)
    select 'store', s.id, w.code, a.audience, case a.audience when 'public' then 50000 + (w.n * 5000) else 80000 + (w.n * 5000) end
    from public.stores s
    cross join (values ('16', 0), ('15', 1), ('06', 2), ('31', 3), ('25', 4), ('19', 5), ('13', 6), ('07', 7), ('47', 8)) as w(code, n)
    cross join (values ('public'), ('business')) as a(audience)
    where s.id in ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004')
    on conflict (owner_kind, owner_id, wilaya_code, audience) do update set fee_cents = excluded.fee_cents;

  insert into public.products (id, store_id, category_id, name_fr, name_ar, description_fr, description_ar, origin, status, perishable)
    values ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Huile d''olive vierge extra (fictif)', 'زيت زيتون بكر ممتاز (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'Algérie', 'active', false)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar, status = 'active', perishable = excluded.perishable;
  insert into public.product_details (product_id, tagline_fr, tagline_ar, description_fr, description_ar, availability, allergens_none)
    values ('d0000000-0000-4000-8000-000000000001', 'Fiche de test (fictif)', 'بطاقة تجريبية (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'in_stock', true)
    on conflict (product_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar;
  insert into public.products (id, store_id, category_id, name_fr, name_ar, description_fr, description_ar, origin, status, perishable)
    values ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Miel de montagne toutes fleurs (fictif)', 'عسل جبلي متعدد الأزهار (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'Algérie', 'active', false)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar, status = 'active', perishable = excluded.perishable;
  insert into public.product_details (product_id, tagline_fr, tagline_ar, description_fr, description_ar, availability, allergens_none)
    values ('d0000000-0000-4000-8000-000000000002', 'Fiche de test (fictif)', 'بطاقة تجريبية (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'in_stock', true)
    on conflict (product_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar;
  insert into public.products (id, store_id, category_id, name_fr, name_ar, description_fr, description_ar, origin, status, perishable)
    values ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', 'Dattes Deglet Nour (fictif)', 'دقلة نور (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'Algérie', 'active', false)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar, status = 'active', perishable = excluded.perishable;
  insert into public.product_details (product_id, tagline_fr, tagline_ar, description_fr, description_ar, availability, allergens_none)
    values ('d0000000-0000-4000-8000-000000000003', 'Fiche de test (fictif)', 'بطاقة تجريبية (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'in_stock', true)
    on conflict (product_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar;
  insert into public.products (id, store_id, category_id, name_fr, name_ar, description_fr, description_ar, origin, status, perishable)
    values ('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', 'Ras el hanout du M''zab (fictif)', 'رأس الحانوت من مزاب (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'Algérie', 'active', false)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar, status = 'active', perishable = excluded.perishable;
  insert into public.product_details (product_id, tagline_fr, tagline_ar, description_fr, description_ar, availability, allergens_none)
    values ('d0000000-0000-4000-8000-000000000004', 'Fiche de test (fictif)', 'بطاقة تجريبية (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'in_stock', true)
    on conflict (product_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar;
  insert into public.products (id, store_id, category_id, name_fr, name_ar, description_fr, description_ar, origin, status, perishable)
    values ('d0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', 'Harissa artisanale (fictif)', 'هريسة تقليدية (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'Algérie', 'active', true)
    on conflict (id) do update set name_fr = excluded.name_fr, name_ar = excluded.name_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar, status = 'active', perishable = excluded.perishable;
  insert into public.product_details (product_id, tagline_fr, tagline_ar, description_fr, description_ar, availability, allergens_none)
    values ('d0000000-0000-4000-8000-000000000005', 'Fiche de test (fictif)', 'بطاقة تجريبية (وهمي)', 'Produit fictif de test.', 'منتج تجريبي وهمي.', 'in_stock', true)
    on conflict (product_id) do update set tagline_fr = excluded.tagline_fr, tagline_ar = excluded.tagline_ar, description_fr = excluded.description_fr, description_ar = excluded.description_ar;

  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'HUILE-1L-F', 'bouteille 1 L', 1000, 120000, 'both', 1, 1)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'LOT-FICTIF-1', 120)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;
  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'HUILE-5L-F', 'bidon 5 L', 5000, 550000, 'b2b', 2, 1)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000002', 'LOT-FICTIF-1', 40)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;
  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000002', 'MIEL-500-F', 'pot 500 g', 500, 220000, 'both', 1, 1)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000003', 'LOT-FICTIF-1', 80)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;
  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002', 'MIEL-C12-F', 'carton de 12 pots', 6000, 2300000, 'b2b', 1, 12)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000004', 'LOT-FICTIF-1', 25)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;
  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000003', 'DATTES-1KG-F', 'boîte 1 kg', 1000, 90000, 'both', 1, 1)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000005', 'LOT-FICTIF-1', 200)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;
  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000003', 'DATTES-5KG-F', 'carton 5 kg', 5000, 400000, 'b2b', 1, 1)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000006', 'e0000000-0000-4000-8000-000000000006', 'LOT-FICTIF-1', 60)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;
  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000004', 'RAS-100-F', 'sachet 100 g', 100, 45000, 'both', 1, 1)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-000000000007', 'LOT-FICTIF-1', 150)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;
  insert into public.skus (id, product_id, code, unit, net_weight_g, price_cents, audience, moq, pack_size)
    values ('e0000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000005', 'HARISSA-200-F', 'pot 200 g', 200, 35000, 'b2c', 1, 1)
    on conflict (id) do update set unit = excluded.unit, net_weight_g = excluded.net_weight_g, price_cents = excluded.price_cents, audience = excluded.audience, moq = excluded.moq, pack_size = excluded.pack_size;
  insert into public.stock_lots (id, sku_id, lot_code, quantity_on_hand) values ('f0000000-0000-4000-8000-000000000008', 'e0000000-0000-4000-8000-000000000008', 'LOT-FICTIF-1', 70)
    on conflict (id) do update set quantity_on_hand = excluded.quantity_on_hand;

  insert into public.sku_price_tiers (sku_id, min_qty, max_qty, unit_price_cents) values ('e0000000-0000-4000-8000-000000000001', 12, null, 110000)
    on conflict (sku_id, min_qty) do update set unit_price_cents = excluded.unit_price_cents;
  insert into public.sku_price_tiers (sku_id, min_qty, max_qty, unit_price_cents) values ('e0000000-0000-4000-8000-000000000005', 10, null, 82000)
    on conflict (sku_id, min_qty) do update set unit_price_cents = excluded.unit_price_cents;
  insert into public.sku_price_tiers (sku_id, min_qty, max_qty, unit_price_cents) values ('e0000000-0000-4000-8000-000000000002', 10, null, 520000)
    on conflict (sku_id, min_qty) do update set unit_price_cents = excluded.unit_price_cents;

  -- Entreprise Business fictive (acheteur Business) : organisation validée, propriétaire actif, rôle BUSINESS_BUYER.
  insert into public.organizations (id, type, name, status) values ('b0000000-0000-4000-8000-000000000010', 'BUSINESS', 'Restaurant Le Tassili (fictif)', 'validated')
    on conflict (id) do update set name = excluded.name, status = 'validated';
  insert into public.memberships (user_id, organization_id, status, is_owner)
    values (biz, 'b0000000-0000-4000-8000-000000000010', 'active', true) on conflict (user_id, organization_id) do update set status = 'active', revoked_at = null, is_owner = true;
  insert into public.role_assignments (user_id, role, scope_type, scope_id)
    select biz, 'BUSINESS_BUYER', 'organization', 'b0000000-0000-4000-8000-000000000010'
    where not exists (select 1 from public.role_assignments where user_id = biz and role = 'BUSINESS_BUYER' and revoked_at is null);

  -- Durée de réservation du stock (nécessaire au panier) : posée seulement si aucune règle active n'existe.
  if not exists (select 1 from public.config_rule_versions where rule_key = 'stock.reservation' and status = 'active') then
    insert into public.config_rule_versions (rule_key, version, scope, valid_from, status, params, author_id, approved_by, reason)
      values ('stock.reservation', (select coalesce(max(version), 0) + 1 from public.config_rule_versions where rule_key = 'stock.reservation'),
              'global', now() - interval '1 day', 'active', '{"ttl_seconds":600}', v1, v1, 'données de test de préproduction (fictif)');
  end if;
end
$seed$;

-- Parcours complets : comptes de l'équipe, commandes à tous les états, avis, questions, appel d'offres (fictifs).
do $parcours$
declare
  v1 uuid; v2 uuid; ach uuid; biz uuid; uid_ uuid; r record;
  wil text := (select name_fr from public.wilayas where code = '16');
begin
  select id into v1 from auth.users where email = 'vendeur1-fictif@example.test';
  select id into v2 from auth.users where email = 'vendeur2-fictif@example.test';
  select id into ach from auth.users where email = 'acheteur-fictif@example.test';
  select id into biz from auth.users where email = 'entreprise-fictif@example.test';
  if v1 is null or v2 is null or ach is null or biz is null then raise exception 'Comptes de test absents'; end if;

  -- Noms affichés (tous marqués fictifs).
  update public.profiles p set display_name = n.name
    from (values ('vendeur1-fictif@example.test', 'Vendeur 1 (fictif)'), ('vendeur2-fictif@example.test', 'Vendeur 2 (fictif)'),
                 ('acheteur-fictif@example.test', 'Acheteur (fictif)'), ('entreprise-fictif@example.test', 'Entreprise (fictif)'),
                 ('manager-fictif@example.test', 'Gestionnaire (fictif)'), ('comptable-fictif@example.test', 'Comptable (fictif)'),
                 ('juriste-fictif@example.test', 'Juriste (fictif)'), ('support-fictif@example.test', 'Support (fictif)'),
                 ('moderateur-fictif@example.test', 'Modérateur (fictif)'), ('commercial-fictif@example.test', 'Commercial (fictif)')) as n(email, name)
    join auth.users u on u.email = n.email where p.id = u.id;

  -- Équipe interne de test : un compte par rôle (l'administrateur est créé à part). Ces rôles exigent la double authentification :
  -- chaque compte enregistre son authentificateur à la première connexion au back-office.
  for r in select * from (values ('manager-fictif@example.test', 'MANAGER'), ('comptable-fictif@example.test', 'COMPTABLE'),
                                 ('juriste-fictif@example.test', 'JURISTE'), ('support-fictif@example.test', 'SUPPORT'),
                                 ('moderateur-fictif@example.test', 'MODERATEUR'), ('commercial-fictif@example.test', 'COMMERCIAL')) as s(email, role) loop
    select id into uid_ from auth.users where email = r.email;
    if uid_ is null then raise exception 'Compte absent : %', r.email; end if;
    insert into public.role_assignments (user_id, role, scope_type)
      select uid_, r.role::public.app_role, 'global'
      where not exists (select 1 from public.role_assignments where user_id = uid_ and role = r.role::public.app_role and revoked_at is null);
  end loop;

  -- Adresses de livraison fictives.
  insert into public.buyer_addresses (id, user_id, label, recipient, line1, city, wilaya)
    values ('a2000000-0000-4000-8000-000000000001', ach, 'Domicile (fictif)', 'Acheteur Fictif', '12 rue de Test (adresse fictive)', 'Alger centre', wil),
           ('a2000000-0000-4000-8000-000000000002', biz, 'Restaurant (fictif)', 'Restaurant Le Tassili (fictif)', '5 boulevard de Test (adresse fictive)', 'Alger centre', wil)
    on conflict (id) do update set label = excluded.label, recipient = excluded.recipient, line1 = excluded.line1, city = excluded.city, wilaya = excluded.wilaya;

  -- Commandes à tous les états (paiement simulé uniquement). Acheteur particulier : 5 commandes ; entreprise : 2.
  for r in select * from (values
      (1, ach, 'a2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'paid_simulated', 1, 'e0000000-0000-4000-8000-000000000001', 'HUILE-1L-F', 'Huile d''olive vierge extra (fictif)', 120000, 2),
      (2, ach, 'a2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'preparing', 3, 'e0000000-0000-4000-8000-000000000003', 'MIEL-500-F', 'Miel de montagne toutes fleurs (fictif)', 220000, 1),
      (3, ach, 'a2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'shipped', 5, 'e0000000-0000-4000-8000-000000000005', 'DATTES-1KG-F', 'Dattes Deglet Nour (fictif)', 90000, 3),
      (4, ach, 'a2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'delivered', 12, 'e0000000-0000-4000-8000-000000000001', 'HUILE-1L-F', 'Huile d''olive vierge extra (fictif)', 120000, 1),
      (5, ach, 'a2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004', 'delivered', 20, 'e0000000-0000-4000-8000-000000000007', 'RAS-100-F', 'Ras el hanout du M''zab (fictif)', 45000, 2),
      (6, biz, 'a2000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003', 'delivered', 15, 'e0000000-0000-4000-8000-000000000006', 'DATTES-5KG-F', 'Dattes Deglet Nour (fictif)', 400000, 2),
      (7, biz, 'a2000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'preparing', 2, 'e0000000-0000-4000-8000-000000000004', 'MIEL-C12-F', 'Miel de montagne toutes fleurs (fictif)', 2300000, 1)
    ) as o(n, buyer, addr, store, status, days, sku, code, pname, price, qty) loop
    insert into public.orders (id, buyer_id, store_id, status, total_cents, address, created_at)
      values (('a1000000-0000-4000-8000-00000000000' || r.n)::uuid, r.buyer, r.store::uuid, r.status::public.order_status, r.price * r.qty,
              (select jsonb_build_object('id', a.id, 'label', a.label, 'recipient', a.recipient, 'line1', a.line1, 'city', a.city, 'wilaya', a.wilaya)
                 from public.buyer_addresses a where a.id = r.addr::uuid),
              now() - (r.days || ' days')::interval)
      on conflict (id) do update set status = excluded.status, total_cents = excluded.total_cents;
    insert into public.order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity)
      values (('a1000000-0000-4000-8000-00000000000' || r.n)::uuid, r.sku::uuid, r.code, r.pname, r.price, r.qty)
      on conflict (order_id, sku_id) do update set quantity = excluded.quantity, unit_price_cents = excluded.unit_price_cents;
    -- Historique : une ligne par étape atteinte (supprimé puis réécrit, la table est append-only hors rejeu de ce jeu de test).
    delete from public.order_events where order_id = ('a1000000-0000-4000-8000-00000000000' || r.n)::uuid;
    insert into public.order_events (order_id, status, actor_id, reason, created_at)
      select ('a1000000-0000-4000-8000-00000000000' || r.n)::uuid, s.st::public.order_status, case when s.st = 'paid_simulated' then r.buyer else v1 end,
             case when s.st = 'paid_simulated' then 'paiement simulé' else null end, now() - ((r.days - s.k) || ' days')::interval
        from (values ('paid_simulated', 0, 1), ('preparing', 1, 2), ('shipped', 2, 3), ('delivered', 3, 4)) as s(st, k, rank)
       where s.rank <= case r.status when 'paid_simulated' then 1 when 'preparing' then 2 when 'shipped' then 3 else 4 end;
  end loop;

  -- Avis vérifiés (commandes livrées) et questions-réponses.
  insert into public.product_reviews (id, product_id, order_id, buyer_id, rating, body)
    values ('a4000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000004', ach, 5, 'Avis fictif : très bonne huile, livraison rapide.'),
           ('a4000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000005', ach, 4, 'Avis fictif : mélange parfumé, emballage soigné.'),
           ('a4000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000006', biz, 5, 'Avis fictif : cartons bien conditionnés, qualité constante.')
    on conflict (id) do update set rating = excluded.rating, body = excluded.body;
  insert into public.product_questions (id, product_id, asker_id, question, answer, answered_at)
    values ('a5000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', ach, 'Question fictive : l''huile est-elle de la dernière récolte ?', 'Réponse fictive : oui, pressée à froid cette saison.', now() - interval '3 days'),
           ('a5000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', ach, 'Question fictive : le pot de 500 g contient-il du sucre ajouté ?', null, null)
    on conflict (id) do update set question = excluded.question, answer = excluded.answer, answered_at = excluded.answered_at;

  -- Appels d'offres et devis : fonctionnalités activées sur la préproduction pour pouvoir les parcourir (réglage de test).
  update public.feature_flags set enabled = true, updated_at = now() where flag in ('business.rfq', 'business.quotes');
  insert into public.rfqs (id, buyer_org_id, requested_by, title, details, quantity, unit, deadline, status)
    values ('a3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000010', biz, 'Huile d''olive en vrac (fictif)',
            'Appel d''offres fictif de test : 100 litres, livraison à Alger.', 100, 'L', now() + interval '14 days', 'open')
    on conflict (id) do update set title = excluded.title, details = excluded.details, deadline = excluded.deadline;
  insert into public.rfq_responses (id, rfq_id, store_id, unit_price_cents, lead_time_days, note, responded_by)
    values ('a3100000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 95000, 5, 'Offre fictive (valeur de test).', v1),
           ('a3100000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 105000, 3, 'Offre fictive (valeur de test).', v2)
    on conflict (id) do update set unit_price_cents = excluded.unit_price_cents, lead_time_days = excluded.lead_time_days;
end
$parcours$;

commit;
