-- Appels d'offres B2B (B2B-02) : une organisation professionnelle validée publie un besoin ; les boutiques répondent par une offre
-- (une par boutique) ; l'acheteur attribue ou clôt. Aucune coordonnée n'est échangée ; l'attribution ne crée pas de commande
-- (elle se conclut par le devis versionné existant). Activé par le drapeau « business.rfq » (désactivé par défaut).
insert into public.feature_flags (flag, description) values ('business.rfq', 'Appels d''offres Mentouji Business (B2B-02)') on conflict (flag) do nothing;
create type public.rfq_status as enum ('open', 'awarded', 'closed');
create table public.rfqs (
  id uuid primary key default gen_random_uuid(),
  buyer_org_id uuid not null references public.organizations (id),
  requested_by uuid not null references public.profiles (id),
  title text not null check (length(btrim(title)) between 3 and 120),
  details text check (details is null or length(details) <= 2000),
  quantity integer not null check (quantity between 1 and 1000000),
  unit text not null check (length(btrim(unit)) between 1 and 20),
  deadline timestamptz not null,
  status public.rfq_status not null default 'open',
  awarded_response uuid,
  created_at timestamptz not null default now()
);
create table public.rfq_responses (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  unit_price_cents bigint not null check (unit_price_cents > 0),
  lead_time_days integer not null check (lead_time_days between 0 and 365),
  note text check (note is null or length(note) <= 1000),
  responded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (rfq_id, store_id)
);
alter table public.rfqs add constraint rfqs_awarded_fk foreign key (awarded_response) references public.rfq_responses (id);

alter table public.rfqs enable row level security;
alter table public.rfq_responses enable row level security;
-- Un appel d'offres ouvert est visible des vendeurs (au moins une boutique avec quote.respond) ; l'acheteur voit toujours le sien.
create policy rfqs_select on public.rfqs for select to authenticated using (
  iam.can_on_org('org.read', buyer_org_id)
  or (status = 'open' and exists (select 1 from public.stores s where iam.can_on_store('quote.respond', s.id))));
-- Une réponse est visible de l'acheteur et de la boutique qui l'a faite (jamais des boutiques concurrentes).
create policy rfq_responses_select on public.rfq_responses for select to authenticated using (
  iam.can_on_store('store.read', store_id)
  or exists (select 1 from public.rfqs r where r.id = rfq_id and iam.can_on_org('org.read', r.buyer_org_id)));
grant select on public.rfqs, public.rfq_responses to authenticated;

create or replace function public.rfq_publish(p_org uuid, p_title text, p_details text, p_qty integer, p_unit text, p_deadline timestamptz)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare rid uuid;
begin
  if auth.uid() is null or not iam.can_on_org('quote.request', p_org) then raise exception 'quote.request requis' using errcode = '42501'; end if;
  if not public.feature_enabled('business.rfq') then raise exception 'Appels d''offres non activés' using errcode = '23514'; end if;
  if not iam.org_validated(p_org) then raise exception 'Organisation non validée' using errcode = '23514'; end if;
  if p_deadline <= now() or p_deadline > now() + interval '90 days' then raise exception 'Échéance invalide' using errcode = '23514'; end if;
  insert into public.rfqs (buyer_org_id, requested_by, title, details, quantity, unit, deadline)
  values (p_org, auth.uid(), btrim(p_title), p_details, p_qty, btrim(p_unit), p_deadline) returning id into rid;
  perform iam.audit('rfq.published', 'rfq', rid, 'organization', p_org, null, '{}'::jsonb);
  return rid;
end $$;

create or replace function public.rfq_respond(p_rfq uuid, p_store uuid, p_price_cents bigint, p_lead_days integer, p_note text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.rfqs; rid uuid;
begin
  select * into r from public.rfqs where id = p_rfq for update;
  if r.id is null then raise exception 'Appel d''offres introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_store('quote.respond', p_store) then raise exception 'quote.respond requis' using errcode = '42501'; end if;
  if r.status <> 'open' or r.deadline <= now() then raise exception 'Appel d''offres clos' using errcode = '23514'; end if;
  if not exists (select 1 from public.stores s where s.id = p_store and s.status = 'active') then raise exception 'Boutique indisponible' using errcode = '23514'; end if;
  insert into public.rfq_responses (rfq_id, store_id, unit_price_cents, lead_time_days, note, responded_by)
  values (p_rfq, p_store, p_price_cents, p_lead_days, p_note, auth.uid())
  on conflict (rfq_id, store_id) do update set unit_price_cents = excluded.unit_price_cents, lead_time_days = excluded.lead_time_days, note = excluded.note,
    responded_by = excluded.responded_by
  returning id into rid;
  return rid;
end $$;

create or replace function public.rfq_award(p_rfq uuid, p_response uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.rfqs;
begin
  select * into r from public.rfqs where id = p_rfq for update;
  if r.id is null then raise exception 'Appel d''offres introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_org('quote.request', r.buyer_org_id) then raise exception 'quote.request requis' using errcode = '42501'; end if;
  if r.status <> 'open' then raise exception 'Appel d''offres déjà clos' using errcode = '23514'; end if;
  if not exists (select 1 from public.rfq_responses x where x.id = p_response and x.rfq_id = p_rfq) then
    raise exception 'Réponse inconnue pour cet appel d''offres' using errcode = '23514'; end if;
  update public.rfqs set status = 'awarded', awarded_response = p_response where id = p_rfq;
  perform iam.audit('rfq.awarded', 'rfq', p_rfq, 'organization', r.buyer_org_id, null, jsonb_build_object('response', p_response));
end $$;

create or replace function public.rfq_close(p_rfq uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.rfqs;
begin
  select * into r from public.rfqs where id = p_rfq for update;
  if r.id is null then raise exception 'Appel d''offres introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not iam.can_on_org('quote.request', r.buyer_org_id) then raise exception 'quote.request requis' using errcode = '42501'; end if;
  if r.status <> 'open' then raise exception 'Appel d''offres déjà clos' using errcode = '23514'; end if;
  update public.rfqs set status = 'closed' where id = p_rfq;
end $$;

revoke all on function public.rfq_publish(uuid, text, text, integer, text, timestamptz), public.rfq_respond(uuid, uuid, bigint, integer, text),
  public.rfq_award(uuid, uuid), public.rfq_close(uuid) from public, anon;
grant execute on function public.rfq_publish(uuid, text, text, integer, text, timestamptz), public.rfq_respond(uuid, uuid, bigint, integer, text),
  public.rfq_award(uuid, uuid), public.rfq_close(uuid) to authenticated;
