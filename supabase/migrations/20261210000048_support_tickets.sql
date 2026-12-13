-- Tickets de support : ouverts par tout compte connecté (éventuellement liés à une commande dont il est l'acheteur ou le vendeur), traités par
-- le support (permission support.read : SUPPORT, MANAGER, ADMIN). Les messages sont immuables. Pas de coordonnées de contact exposées.
create type public.ticket_status as enum ('open', 'pending', 'closed');
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id),
  order_id uuid references public.orders (id),
  subject text not null check (length(btrim(subject)) between 3 and 150),
  status public.ticket_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.ticket_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid not null references public.profiles (id),
  staff boolean not null default false,
  body text not null check (length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now()
);
create trigger ticket_messages_immutable before update or delete on public.ticket_messages
  for each row execute function iam.forbid_change();
create index support_tickets_requester_idx on public.support_tickets (requester_id);
create index ticket_messages_ticket_idx on public.ticket_messages (ticket_id);
alter table public.support_tickets enable row level security;
alter table public.ticket_messages enable row level security;
create policy tickets_select on public.support_tickets for select to authenticated
  using (requester_id = auth.uid() or iam.can_global('support.read'));
create policy ticket_messages_select on public.ticket_messages for select to authenticated
  using (exists (select 1 from public.support_tickets t where t.id = ticket_id and (t.requester_id = auth.uid() or iam.can_global('support.read'))));
grant select on public.support_tickets, public.ticket_messages to authenticated;

create or replace function public.ticket_open(p_subject text, p_body text, p_order uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare tid uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if (select count(*) from public.support_tickets where requester_id = auth.uid() and status <> 'closed') >= 10 then
    raise exception 'Trop de tickets ouverts' using errcode = '23514'; end if;
  if p_order is not null and not exists (
    select 1 from public.orders o where o.id = p_order and (o.buyer_id = auth.uid() or iam.can_on_store('store.read', o.store_id))
  ) then raise exception 'Commande inconnue pour ce compte' using errcode = '42501'; end if;
  insert into public.support_tickets (requester_id, order_id, subject) values (auth.uid(), p_order, btrim(p_subject)) returning id into tid;
  insert into public.ticket_messages (ticket_id, author_id, body) values (tid, auth.uid(), btrim(p_body));
  return tid;
end $$;

create or replace function public.ticket_reply(p_ticket uuid, p_body text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.support_tickets; staff boolean;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then raise exception 'Ticket introuvable' using errcode = 'P0002'; end if;
  staff := iam.can_global('support.read');
  if auth.uid() is null or not (t.requester_id = auth.uid() or staff) then raise exception 'Droit requis' using errcode = '42501'; end if;
  if t.status = 'closed' then raise exception 'Ticket clos' using errcode = '23514'; end if;
  insert into public.ticket_messages (ticket_id, author_id, staff, body) values (p_ticket, auth.uid(), staff and t.requester_id <> auth.uid(), btrim(p_body));
  update public.support_tickets set status = case when staff and t.requester_id <> auth.uid() then 'pending' else 'open' end::public.ticket_status, updated_at = now()
  where id = p_ticket;
  if staff and t.requester_id <> auth.uid() then
    perform iam.audit('support.ticket_replied', 'support_ticket', p_ticket, 'global', null, null, '{}'::jsonb); end if;
end $$;

create or replace function public.ticket_close(p_ticket uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.support_tickets;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then raise exception 'Ticket introuvable' using errcode = 'P0002'; end if;
  if auth.uid() is null or not (t.requester_id = auth.uid() or iam.can_global('support.read')) then raise exception 'Droit requis' using errcode = '42501'; end if;
  update public.support_tickets set status = 'closed', updated_at = now() where id = p_ticket;
  perform iam.audit('support.ticket_closed', 'support_ticket', p_ticket, 'global', null, null, '{}'::jsonb);
end $$;

revoke all on function public.ticket_open(text, text, uuid), public.ticket_reply(uuid, text), public.ticket_close(uuid) from public, anon;
grant execute on function public.ticket_open(text, text, uuid), public.ticket_reply(uuid, text), public.ticket_close(uuid) to authenticated;
