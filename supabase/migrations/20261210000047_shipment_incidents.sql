-- Incidents de livraison : signalés par le prestataire ou l'acheteur, traités par l'administration logistique (journalisés).
create type public.incident_kind as enum ('recipient_absent', 'wrong_address', 'damaged', 'delayed', 'refused', 'other');
create table public.shipment_incidents (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  kind public.incident_kind not null,
  description text not null check (length(btrim(description)) between 3 and 1000),
  reported_by uuid not null references public.profiles (id),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution text check (resolution is null or length(btrim(resolution)) between 3 and 1000),
  resolved_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status = 'open') = (resolution is null))
);
create index shipment_incidents_shipment_idx on public.shipment_incidents (shipment_id);
alter table public.shipment_incidents enable row level security;
create policy incidents_select on public.shipment_incidents for select to authenticated using (iam.can_see_shipment(shipment_id));
grant select on public.shipment_incidents to authenticated;

create or replace function public.shipment_incident_report(p_shipment uuid, p_kind public.incident_kind, p_description text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.shipments; o public.orders; pr public.logistics_providers; iid uuid; allowed boolean;
begin
  select * into s from public.shipments where id = p_shipment;
  if s.id is null then raise exception 'Expédition introuvable' using errcode = 'P0002'; end if;
  select * into o from public.orders where id = s.order_id;
  select * into pr from public.logistics_providers where id = s.provider_id;
  allowed := auth.uid() is not null and (o.buyer_id = auth.uid() or iam.can_on_org('logistics.operate', pr.organization_id));
  if not allowed then raise exception 'Droit requis sur cette expédition' using errcode = '42501'; end if;
  if (select count(*) from public.shipment_incidents where shipment_id = p_shipment and status = 'open') >= 5 then
    raise exception 'Trop d''incidents ouverts' using errcode = '23514'; end if;
  insert into public.shipment_incidents (shipment_id, kind, description, reported_by) values (p_shipment, p_kind, btrim(p_description), auth.uid())
  returning id into iid;
  perform iam.audit('logistics.incident_reported', 'shipment_incident', iid, 'organization', pr.organization_id, null, jsonb_build_object('kind', p_kind));
  return iid;
end $$;

create or replace function public.shipment_incident_resolve(p_incident uuid, p_resolution text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.shipment_incidents; org uuid;
begin
  if auth.uid() is null or not iam.can_global('logistics.configure') then raise exception 'logistics.configure requis' using errcode = '42501'; end if;
  select * into i from public.shipment_incidents where id = p_incident for update;
  if i.id is null then raise exception 'Incident introuvable' using errcode = 'P0002'; end if;
  if i.status = 'resolved' then raise exception 'Incident déjà résolu' using errcode = '23514'; end if;
  if p_resolution is null or length(btrim(p_resolution)) < 3 then raise exception 'Résolution obligatoire' using errcode = '23514'; end if;
  update public.shipment_incidents set status = 'resolved', resolution = btrim(p_resolution), resolved_by = auth.uid(), resolved_at = now() where id = p_incident;
  select p.organization_id into org from public.shipments s join public.logistics_providers p on p.id = s.provider_id where s.id = i.shipment_id;
  perform iam.audit('logistics.incident_resolved', 'shipment_incident', p_incident, 'organization', org, p_resolution, '{}'::jsonb);
end $$;

revoke all on function public.shipment_incident_report(uuid, public.incident_kind, text), public.shipment_incident_resolve(uuid, text) from public, anon;
grant execute on function public.shipment_incident_report(uuid, public.incident_kind, text), public.shipment_incident_resolve(uuid, text) to authenticated;
