-- E5.1 : expédition et suivi par un prestataire Logistics (acteur natif). Aucune tarification ni zone en dur :
-- l'affectation est faite par l'administration (logistics.configure) vers un prestataire actif ; le prestataire fait avancer
-- l'expédition (logistics.operate sur son organisation). La commande suit l'expédition (pas de double pilotage).
create type public.shipment_status as enum ('assigned', 'picked_up', 'in_transit', 'delivered', 'failed');

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id),
  provider_id uuid not null references public.logistics_providers (id),
  status public.shipment_status not null default 'assigned',
  tracking_code text not null unique default encode(gen_random_bytes(8), 'hex'),
  created_at timestamptz not null default now()
);
create index shipments_provider_idx on public.shipments (provider_id);

create table public.shipment_events (
  id bigint generated always as identity primary key,
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  status public.shipment_status not null,
  actor_id uuid references public.profiles (id),
  note text,
  created_at timestamptz not null default now()
);
create trigger shipment_events_immutable before update or delete on public.shipment_events
  for each row execute function iam.forbid_change();

alter table public.shipments enable row level security;
alter table public.shipment_events enable row level security;
create or replace function iam.can_see_shipment(p_shipment uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.shipments s
    join public.orders o on o.id = s.order_id
    join public.logistics_providers p on p.id = s.provider_id
    where s.id = p_shipment
      and (o.buyer_id = auth.uid() or iam.can_on_store('store.read', o.store_id)
           or iam.can_on_org('logistics.read', p.organization_id) or iam.can_global('logistics.read')));
$$;
create policy shipments_select on public.shipments for select to authenticated using (iam.can_see_shipment(id));
create policy shipment_events_select on public.shipment_events for select to authenticated using (iam.can_see_shipment(shipment_id));
grant select on public.shipments, public.shipment_events to authenticated;
revoke all on function iam.can_see_shipment(uuid) from public, anon;
grant execute on function iam.can_see_shipment(uuid) to authenticated;

create or replace function public.shipment_assign(p_order uuid, p_provider uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; pr public.logistics_providers; sid uuid;
begin
  if auth.uid() is null or not iam.can_global('logistics.configure') then
    raise exception 'logistics.configure requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if o.status <> 'preparing' then raise exception 'Commande non prête à expédier' using errcode = '23514'; end if;
  select * into pr from public.logistics_providers where id = p_provider;
  if pr.id is null or pr.status <> 'active' then raise exception 'Prestataire inactif ou introuvable' using errcode = '23514'; end if;
  insert into public.shipments (order_id, provider_id) values (p_order, p_provider) returning id into sid;
  insert into public.shipment_events (shipment_id, status, actor_id, note) values (sid, 'assigned', auth.uid(), p_reason);
  perform iam.audit('logistics.shipment_assigned', 'shipment', sid, 'organization', pr.organization_id, p_reason, '{}'::jsonb);
  return sid;
end $$;

create or replace function public.shipment_set_status(p_shipment uuid, p_to public.shipment_status, p_note text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.shipments; pr public.logistics_providers; ok boolean;
begin
  select * into s from public.shipments where id = p_shipment for update;
  if s.id is null then raise exception 'Expédition introuvable' using errcode = 'P0002'; end if;
  select * into pr from public.logistics_providers where id = s.provider_id;
  if not iam.can_on_org('logistics.operate', pr.organization_id) then
    raise exception 'logistics.operate requis' using errcode = '42501'; end if;
  ok := (s.status = 'assigned' and p_to = 'picked_up') or (s.status = 'picked_up' and p_to = 'in_transit')
     or (s.status = 'in_transit' and p_to in ('delivered', 'failed'));
  if not ok then raise exception 'Transition % -> % interdite', s.status, p_to using errcode = '23514'; end if;
  if p_to = 'failed' and (p_note is null or length(btrim(p_note)) = 0) then
    raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  update public.shipments set status = p_to where id = p_shipment;
  insert into public.shipment_events (shipment_id, status, actor_id, note) values (p_shipment, p_to, auth.uid(), p_note);
  if p_to = 'picked_up' then
    update public.orders set status = 'shipped' where id = s.order_id and status = 'preparing';
    insert into public.order_events (order_id, status, actor_id, reason) values (s.order_id, 'shipped', auth.uid(), 'expédition prise en charge');
  elsif p_to = 'delivered' then
    update public.orders set status = 'delivered' where id = s.order_id and status = 'shipped';
    insert into public.order_events (order_id, status, actor_id, reason) values (s.order_id, 'delivered', auth.uid(), 'livraison confirmée');
  end if;
  perform iam.audit('logistics.shipment_status', 'shipment', p_shipment, 'organization', pr.organization_id, p_note,
    jsonb_build_object('from', s.status, 'to', p_to));
end $$;

-- Une fois l'expédition affectée, la commande suit l'expédition : le vendeur ne peut plus la faire passer à expédiée/livrée.
create or replace function public.order_set_status(p_order uuid, p_to public.order_status, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; org uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if not iam.can_on_store('store.manage', o.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_to in ('shipped', 'delivered') and exists (select 1 from public.shipments where order_id = p_order) then
    raise exception 'Statut piloté par l''expédition logistique' using errcode = '23514'; end if;
  if not ((o.status = 'paid_simulated' and p_to = 'preparing') or (o.status = 'preparing' and p_to = 'shipped')
          or (o.status = 'shipped' and p_to = 'delivered')) then
    raise exception 'Transition % -> % interdite', o.status, p_to using errcode = '23514'; end if;
  update public.orders set status = p_to where id = p_order;
  insert into public.order_events (order_id, status, actor_id, reason) values (p_order, p_to, auth.uid(), p_reason);
  select organization_id into org from public.stores where id = o.store_id;
  perform iam.audit('order.status_changed', 'order', p_order, 'organization', org, p_reason,
    jsonb_build_object('from', o.status, 'to', p_to));
end $$;

revoke all on function public.shipment_assign(uuid, uuid, text), public.shipment_set_status(uuid, public.shipment_status, text) from public, anon;
grant execute on function public.shipment_assign(uuid, uuid, text), public.shipment_set_status(uuid, public.shipment_status, text) to authenticated;
