-- Issue #13 point 04 : contrôle des photos plus fidèle à la réalité.
-- 1) Une photo n'est comptée que si son objet existe réellement dans le stockage (quand le schéma `storage` est présent) :
--    un enregistrement sans fichier (téléversement interrompu) ne suffit plus.
-- 2) Rapport de conformité pour préparer l'activation de `product_photos_enforced` en préproduction, sans l'activer.
-- Le réglage reste à 0 par défaut ; son activation est une décision du propriétaire.
create or replace function public.product_photos_ok(p_product uuid)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare n integer; has_label boolean; need integer;
begin
  need := coalesce((select int_value from public.iam_settings where key = 'product_min_photos'), 3);
  if to_regclass('storage.objects') is null then
    select count(*), coalesce(bool_or(kind = 'label'), false) into n, has_label
      from public.product_photos where product_id = p_product;
  else
    execute $q$select count(*), coalesce(bool_or(ph.kind = 'label'), false)
      from public.product_photos ph
      where ph.product_id = $1
        and exists (select 1 from storage.objects o where o.bucket_id = 'produits' and o.name = ph.storage_path)$q$
      into n, has_label using p_product;
  end if;
  return n >= need and has_label;
end $$;

-- Rapport : produits soumis ou publiés qui ne respecteraient pas la règle si elle était activée (catalog.moderate).
create or replace function public.product_photos_report()
returns table (product_id uuid, store_id uuid, status public.product_status, photos integer, has_label boolean, compliant boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_global('catalog.moderate') then raise exception 'catalog.moderate requis' using errcode = '42501'; end if;
  return query
    select p.id, p.store_id, p.status,
           (select count(*)::integer from public.product_photos ph where ph.product_id = p.id),
           exists (select 1 from public.product_photos ph where ph.product_id = p.id and ph.kind = 'label'),
           public.product_photos_ok(p.id)
      from public.products p where p.status in ('submitted', 'active') order by p.created_at, p.id;
end $$;
revoke all on function public.product_photos_ok(uuid), public.product_photos_report() from public, anon;
grant execute on function public.product_photos_ok(uuid), public.product_photos_report() to authenticated;
