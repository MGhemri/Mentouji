-- Mise en avant : liste publique des boutiques actuellement mises en avant (tri du catalogue). Ne révèle que
-- les boutiques déjà publiques (actives, organisation validée) et la mise en avant elle-même, jamais le prix ni la facturation.
create or replace function public.featured_store_ids() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select f.store_id from public.store_featured f
  join public.stores s on s.id = f.store_id
  where f.starts_on <= current_date and current_date < f.ends_on
    and s.status = 'active' and iam.org_validated(s.organization_id);
$$;
revoke all on function public.featured_store_ids() from public;
grant execute on function public.featured_store_ids() to anon, authenticated;
