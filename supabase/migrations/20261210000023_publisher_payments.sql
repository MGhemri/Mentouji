-- Décisions du propriétaire (11/12) : (1) informations de l'éditeur de facture modifiables par l'administration seule, sans valeur
-- en dur, avec trace d'audit (EURL Pandora Box, RC non encore délivré : champ vide autorisé) ; (2) modes de paiement au choix du
-- vendeur par boutique : à la livraison, carte CIB, Edahabia, BaridiMob (avec preuve) ou virement. Le paiement revient directement
-- au vendeur ; AUCUN encaissement réel n'est branché ici (paiement simulé uniquement).
create table public.publisher_info (
  key text primary key check (key in ('legal_name','legal_form','address','nif','nis','rc','tax_article','vat_regime','vat_rate')),
  value text not null default '',
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
insert into public.publisher_info (key) values
  ('legal_name'),('legal_form'),('address'),('nif'),('nis'),('rc'),('tax_article'),('vat_regime'),('vat_rate');
alter table public.publisher_info enable row level security;
create policy publisher_select on public.publisher_info for select to authenticated using (iam.can_global('config.read'));
grant select on public.publisher_info to authenticated;

create or replace function public.publisher_set(p_key text, p_value text, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare old text;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if p_key = 'vat_rate' and btrim(coalesce(p_value, '')) <> ''
     and (btrim(p_value) !~ '^[0-9]{1,3}([.,][0-9]{1,2})?$' or replace(btrim(p_value), ',', '.')::numeric > 100) then
    raise exception 'Taux de TVA invalide' using errcode = '23514'; end if;
  select value into old from public.publisher_info where key = p_key for update;
  if not found then raise exception 'Champ inconnu' using errcode = 'P0002'; end if;
  update public.publisher_info set value = btrim(coalesce(p_value, '')), updated_by = auth.uid(), updated_at = now() where key = p_key;
  perform iam.audit('publisher.updated', 'publisher_info', null, 'global', null, p_reason,
    jsonb_build_object('key', p_key, 'old', old, 'new', btrim(coalesce(p_value, ''))));
end $$;
revoke all on function public.publisher_set(text, text, text) from public, anon;
grant execute on function public.publisher_set(text, text, text) to authenticated;

create type public.payment_method as enum ('cod', 'card_cib', 'card_edahabia', 'baridimob', 'transfer');
create table public.store_payment_methods (
  store_id uuid not null references public.stores (id) on delete cascade,
  method public.payment_method not null,
  enabled boolean not null default true,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (store_id, method)
);
alter table public.store_payment_methods enable row level security;
create policy spm_select on public.store_payment_methods for select to authenticated
  using (exists (select 1 from public.stores s where s.id = store_id));
grant select on public.store_payment_methods to authenticated;

create or replace function public.store_payment_method_set(p_store uuid, p_method public.payment_method, p_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_on_store('store.manage', p_store) then
    raise exception 'store.manage requis' using errcode = '42501'; end if;
  insert into public.store_payment_methods (store_id, method, enabled, updated_by) values (p_store, p_method, p_enabled, auth.uid())
    on conflict (store_id, method) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  perform iam.audit('store.payment_method', 'store', p_store, 'organization',
    (select organization_id from public.stores where id = p_store), null,
    jsonb_build_object('method', p_method, 'enabled', p_enabled));
end $$;
revoke all on function public.store_payment_method_set(uuid, public.payment_method, boolean) from public, anon;
grant execute on function public.store_payment_method_set(uuid, public.payment_method, boolean) to authenticated;
