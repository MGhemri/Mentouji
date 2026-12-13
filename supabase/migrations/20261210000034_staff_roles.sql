-- Rôles d'équipe : droits au plus juste (moindre privilège), contrôles côté serveur, journal d'audit (décision Neo, 11/12).
--  COMPTABLE   : lecture financière, journal financier, export des écritures, enregistrement des paiements des vendeurs ; aucun réglage.
--  JURISTE     : contrats, litiges et retours, documents d'inscription (métadonnées), versions des CGU / contrats types, arbitrage.
--  SUPPORT     : commande traitée avec coordonnées, accès motivé et journalisé ; ni réglages ni finances.
--  MODERATEUR  : validation / refus / masquage des produits ; aucune gestion de boutique ni de finances.
-- Nomination : le manager nomme COMMERCIAL, SUPPORT, MODERATEUR ; COMPTABLE et JURISTE seulement par l'administrateur.

create or replace function iam.is_internal(r public.app_role) returns boolean
language sql immutable as $$ select r in ('COMMERCIAL', 'MANAGER', 'ADMIN', 'COMPTABLE', 'JURISTE', 'SUPPORT', 'MODERATEUR'); $$;

create or replace function iam.validate_role_assignment() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare org_kind public.org_type;
begin
  if new.role in ('BUYER', 'ADMIN', 'COMPTABLE', 'JURISTE', 'SUPPORT', 'MODERATEUR') and new.scope_type <> 'global' then
    raise exception 'Le rôle % est global uniquement', new.role using errcode = '23514';
  end if;
  if new.role in ('SELLER', 'BUSINESS_BUYER', 'LOGISTICS_OPERATOR') then
    if new.scope_type <> 'organization' then
      raise exception 'Le rôle % exige une portée organisation', new.role using errcode = '23514';
    end if;
    select o.type into org_kind from public.organizations o where o.id = new.scope_id;
    if org_kind is null
       or (new.role = 'SELLER' and org_kind <> 'SELLER')
       or (new.role = 'BUSINESS_BUYER' and org_kind <> 'BUSINESS')
       or (new.role = 'LOGISTICS_OPERATOR' and org_kind <> 'LOGISTICS') then
      raise exception 'Type d''organisation incompatible avec le rôle %', new.role using errcode = '23514';
    end if;
  end if;
  if new.role in ('COMMERCIAL', 'MANAGER') and new.scope_type not in ('global', 'territory') then
    raise exception 'Le rôle % exige une portée territoire ou globale', new.role using errcode = '23514';
  end if;
  return new;
end $$;

insert into public.permissions (key, description) values
  ('accounting.read', 'Lire factures, contrats vendeurs, preuves de paiement et mentions éditeur (audit financier)'),
  ('accounting.journal', 'Consulter le journal financier'),
  ('accounting.export', 'Exporter les écritures comptables'),
  ('billing.record_payment', 'Enregistrer le paiement d''une facture vendeur'),
  ('legal.read', 'Lire contrats, retours et litiges, documents d''inscription (métadonnées)'),
  ('legal.decide', 'Arbitrer un litige de retour'),
  ('legal.documents.manage', 'Publier les versions des CGU et contrats types'),
  ('support.read', 'Consulter une commande avec coordonnées pour la traiter (accès motivé et journalisé)'),
  ('catalog.moderate', 'Valider, refuser ou masquer un produit');
insert into public.role_permissions (role, permission) values
  ('COMPTABLE', 'accounting.read'), ('COMPTABLE', 'accounting.journal'), ('COMPTABLE', 'accounting.export'),
  ('COMPTABLE', 'billing.record_payment'),
  ('JURISTE', 'legal.read'), ('JURISTE', 'legal.decide'), ('JURISTE', 'legal.documents.manage'),
  ('SUPPORT', 'support.read'),
  ('MODERATEUR', 'catalog.moderate'),
  ('ADMIN', 'accounting.read'), ('ADMIN', 'accounting.journal'), ('ADMIN', 'accounting.export'),
  ('ADMIN', 'billing.record_payment'), ('ADMIN', 'legal.read'), ('ADMIN', 'legal.decide'),
  ('ADMIN', 'legal.documents.manage'), ('ADMIN', 'support.read'), ('ADMIN', 'catalog.moderate'),
  ('MANAGER', 'billing.record_payment'), ('MANAGER', 'support.read'), ('MANAGER', 'catalog.moderate');

-- Nomination : le manager ne nomme que commercial, support et modérateur.
create or replace function public.grant_role(
  p_user uuid, p_role public.app_role, p_scope_type public.scope_type, p_scope_id uuid, p_reason text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare new_id uuid;
begin
  if auth.uid() is null or not iam.can_global('role.assign') then
    raise exception 'Permission role.assign requise' using errcode = '42501';
  end if;
  if p_role in ('MANAGER', 'ADMIN', 'COMPTABLE', 'JURISTE') and not iam.can_global('role.assign.privileged') then
    raise exception 'Seul l''administrateur nomme un manager, un administrateur, un comptable ou un juriste' using errcode = '42501';
  end if;
  if not iam.can_global('role.assign.privileged') and p_role not in ('COMMERCIAL', 'SUPPORT', 'MODERATEUR') then
    raise exception 'Le manager nomme uniquement les rôles d''équipe (commercial, support, modérateur)' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'Auto-attribution de rôle interdite' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  if p_scope_type = 'organization' and not exists (
      select 1 from public.memberships m
      where m.user_id = p_user and m.organization_id = p_scope_id and m.status = 'active') then
    raise exception 'Appartenance active requise pour un rôle d''organisation' using errcode = '23514';
  end if;
  insert into public.role_assignments (user_id, role, scope_type, scope_id, granted_by)
  values (p_user, p_role, p_scope_type, p_scope_id, auth.uid()) returning id into new_id;
  perform iam.audit('role.granted', 'role_assignment', new_id, p_scope_type, p_scope_id, p_reason,
    jsonb_build_object('user', p_user, 'role', p_role));
  return new_id;
end $$;

create or replace function public.revoke_role(p_assignment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare ra public.role_assignments;
begin
  if auth.uid() is null or not iam.can_global('role.assign') then
    raise exception 'Permission role.assign requise' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514';
  end if;
  select * into ra from public.role_assignments where id = p_assignment and revoked_at is null for update;
  if ra.id is null then raise exception 'Attribution introuvable ou déjà retirée' using errcode = 'P0002'; end if;
  if not iam.can_global('role.assign.privileged') and ra.role not in ('COMMERCIAL', 'SUPPORT', 'MODERATEUR') then
    raise exception 'Le manager retire uniquement les rôles d''équipe (commercial, support, modérateur)' using errcode = '42501';
  end if;
  update public.role_assignments set revoked_at = now(), revoked_by = auth.uid() where id = ra.id;
  perform iam.audit('role.revoked', 'role_assignment', ra.id, ra.scope_type, ra.scope_id, p_reason,
    jsonb_build_object('user', ra.user_id, 'role', ra.role));
end $$;

-- Lectures en lecture seule pour la comptabilité et le juridique.
drop policy invoices_select on public.seller_invoices;
create policy invoices_select on public.seller_invoices for select to authenticated
  using (iam.can_on_org('org.read', organization_id) or iam.can_global('billing.manage') or iam.can_global('accounting.read'));
drop policy contracts_select on public.seller_contracts;
create policy contracts_select on public.seller_contracts for select to authenticated
  using (iam.can_on_org('org.read', organization_id) or iam.can_global('billing.manage')
         or iam.can_global('accounting.read') or iam.can_global('legal.read'));
drop policy proofs_select on public.payment_proofs;
create policy proofs_select on public.payment_proofs for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = auth.uid())
         or iam.can_global('payment.verify') or iam.can_global('accounting.read'));
drop policy publisher_select on public.publisher_info;
create policy publisher_select on public.publisher_info for select to authenticated
  using (iam.can_global('config.read') or iam.can_global('accounting.read'));
drop policy returns_select on public.order_returns;
create policy returns_select on public.order_returns for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_returns.order_id
                 and (o.buyer_id = auth.uid() or iam.can_on_store('store.read', o.store_id)))
         or iam.can_global('legal.read'));
drop policy documents_select on public.dossier_documents;
create policy documents_select on public.dossier_documents for select to authenticated
  using (iam.is_org_owner(organization_id) or iam.can_on_org('org.read', organization_id) or iam.can_global('legal.read'));
drop policy products_select on public.products;
create policy products_select on public.products for select to authenticated
  using (iam.product_public(id) or iam.can_on_store('store.read', store_id) or iam.can_global('catalog.moderate'));

-- Paiement d'une facture : comptable ou gestion de la facturation.
create or replace function public.invoice_mark_paid(p_invoice uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.seller_invoices;
begin
  if auth.uid() is null or not (iam.can_global('billing.manage') or iam.can_global('billing.record_payment')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  select * into i from public.seller_invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Facture introuvable' using errcode = 'P0002'; end if;
  if i.status <> 'issued' then raise exception 'Facture déjà réglée ou annulée' using errcode = '23514'; end if;
  update public.seller_invoices set status = 'paid', paid_at = now() where id = p_invoice;
  perform iam.audit('billing.invoice_paid', 'organization', i.organization_id, 'organization', i.organization_id, p_reason,
    jsonb_build_object('invoice', i.number));
  if exists (select 1 from public.billing_suspensions where organization_id = i.organization_id)
     and not exists (select 1 from public.seller_invoices where organization_id = i.organization_id and status = 'issued' and due_at < now()) then
    update public.organizations set status = 'validated' where id = i.organization_id and status = 'suspended';
    delete from public.billing_suspensions where organization_id = i.organization_id;
    perform iam.audit('billing.reactivated', 'organization', i.organization_id, 'organization', i.organization_id, p_reason, '{}'::jsonb);
  end if;
end $$;

-- Journal financier (audit) : actions de facturation, paiement, éditeur et règles financières.
create or replace function public.accounting_journal(p_from timestamptz, p_to timestamptz)
returns table (created_at timestamptz, actor_id uuid, action text, target_type text, target_id uuid, reason text, details jsonb)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not iam.can_global('accounting.journal') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  return query select a.at, a.actor_id, a.action, a.target_type, a.target_id, a.reason, a.details
    from public.audit_events a
   where a.at >= p_from and a.at < p_to
     and (a.action ~ '^(billing|payment|invoice|publisher|accounting)\.'
          or (a.action like 'config.%' and (a.details ->> 'rule_key') ~ '^(billing|orders\.payment|finance)'))
   order by a.at;
end $$;

-- Export des écritures d'une période (factures émises, mentions et lignes).
create or replace function public.accounting_export(p_period date)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare res jsonb;
begin
  if auth.uid() is null or not iam.can_global('accounting.export') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'number', i.number, 'kind', i.kind, 'organization_id', i.organization_id, 'period', i.period,
      'amount_cents', i.amount_cents, 'vat_cents', i.vat_cents, 'total_cents', i.total_cents, 'status', i.status,
      'issued_at', i.issued_at, 'due_at', i.due_at, 'paid_at', i.paid_at, 'publisher', i.publisher, 'lines', i.lines)
      order by i.number), '[]'::jsonb)
    into res from public.seller_invoices i where i.period = date_trunc('month', p_period)::date;
  perform iam.audit('accounting.exported', 'seller_invoices', null, 'global', null, 'export des écritures',
    jsonb_build_object('period', p_period));
  return res;
end $$;

-- Arbitrage d'un litige de retour par le juriste : décision motivée sur un retour demandé ou refusé.
create or replace function public.return_arbitrate(p_return uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.order_returns; o public.orders;
begin
  if auth.uid() is null or not iam.can_global('legal.decide') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  select * into r from public.order_returns where id = p_return for update;
  if r.id is null then raise exception 'Retour introuvable' using errcode = 'P0002'; end if;
  if r.status not in ('requested', 'rejected') then raise exception 'Litige non arbitrable dans cet état' using errcode = '23514'; end if;
  select * into o from public.orders where id = r.order_id;
  update public.order_returns set status = case when p_accept then 'approved' else 'rejected' end::public.return_status,
    decided_by = auth.uid(), decision_reason = p_reason, decided_at = now() where id = p_return;
  perform iam.audit('return.arbitrated', 'order', r.order_id, 'organization',
    (select organization_id from public.stores where id = o.store_id), p_reason,
    jsonb_build_object('accepted', p_accept, 'from', r.status));
end $$;

-- Versions des CGU et contrats types (immuables ; une nouvelle version remplace la précédente).
create table public.legal_documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('cgu', 'cgv', 'seller_contract', 'business_contract', 'privacy')),
  version integer not null check (version > 0),
  locale text not null check (locale in ('fr', 'ar')),
  title text not null check (length(btrim(title)) > 0),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now(),
  published_by uuid not null references public.profiles (id),
  reason text not null check (length(btrim(reason)) > 0),
  unique (kind, locale, version)
);
alter table public.legal_documents enable row level security;
create policy legal_documents_select on public.legal_documents for select to authenticated
  using (iam.can_global('legal.read') or iam.can_global('legal.documents.manage') or iam.can_global('config.read'));
grant select on public.legal_documents to authenticated;
create or replace function iam.legal_documents_guard() returns trigger language plpgsql as $$
begin raise exception 'Version de document juridique immuable : publier une nouvelle version' using errcode = '42501'; end $$;
create trigger legal_documents_immutable before update or delete on public.legal_documents
  for each row execute function iam.legal_documents_guard();

create or replace function public.legal_document_publish(p_kind text, p_locale text, p_title text, p_sha256 text, p_reason text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v integer;
begin
  if auth.uid() is null or not iam.can_global('legal.documents.manage') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('legal:' || p_kind || p_locale));
  select coalesce(max(version), 0) + 1 into v from public.legal_documents where kind = p_kind and locale = p_locale;
  insert into public.legal_documents (kind, version, locale, title, content_sha256, published_by, reason)
  values (p_kind, v, p_locale, p_title, p_sha256, auth.uid(), p_reason);
  perform iam.audit('legal.document_published', 'legal_document', null, 'global', null, p_reason,
    jsonb_build_object('kind', p_kind, 'locale', p_locale, 'version', v));
  return v;
end $$;

-- Support : une commande avec coordonnées, sur motif (référence de ticket), chaque accès est journalisé.
create or replace function public.support_order(p_order uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; res jsonb;
begin
  if auth.uid() is null or not iam.can_global('support.read') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  select * into o from public.orders where id = p_order;
  if o.id is null then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  perform iam.audit('support.order_viewed', 'order', o.id, 'global', null, p_reason, '{}'::jsonb);
  select jsonb_build_object('id', o.id, 'status', o.status, 'total_cents', o.total_cents, 'created_at', o.created_at,
      'address', o.address,
      'items', coalesce((select jsonb_agg(jsonb_build_object('sku_code', i.sku_code, 'product_name', i.product_name,
                 'unit_price_cents', i.unit_price_cents, 'quantity', i.quantity)) from public.order_items i where i.order_id = o.id), '[]'::jsonb))
    into res;
  return res;
end $$;

-- Modération du catalogue : modérateur (catalog.moderate) ou modération de boutique.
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

revoke all on function public.accounting_journal(timestamptz, timestamptz), public.accounting_export(date),
  public.return_arbitrate(uuid, boolean, text), public.legal_document_publish(text, text, text, text, text),
  public.support_order(uuid, text) from public, anon;
grant execute on function public.accounting_journal(timestamptz, timestamptz), public.accounting_export(date),
  public.return_arbitrate(uuid, boolean, text), public.legal_document_publish(text, text, text, text, text),
  public.support_order(uuid, text) to authenticated;
revoke all on function iam.legal_documents_guard() from public, anon, authenticated;
