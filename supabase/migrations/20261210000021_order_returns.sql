-- E3 : retour d'une commande livrée. Fenêtre de retour lue dans la configuration versionnée (règle `orders.returns`,
-- paramètre `window_days`) : sans règle active, aucun retour n'est possible (rien de commercial en dur).
alter type public.order_status add value if not exists 'returned';
create type public.return_status as enum ('requested', 'approved', 'rejected', 'received');

create table public.order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id),
  requested_by uuid not null references public.profiles (id),
  reason text not null check (length(btrim(reason)) > 0),
  status public.return_status not null default 'requested',
  decided_by uuid references public.profiles (id),
  decision_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  received_at timestamptz
);
alter table public.order_returns enable row level security;
create policy returns_select on public.order_returns for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_returns.order_id
                 and (o.buyer_id = auth.uid() or iam.can_on_store('store.read', o.store_id))));
grant select on public.order_returns to authenticated;

create or replace function public.return_request(p_order uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; rule public.config_rule_versions; days integer; delivered timestamptz; rid uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.buyer_id <> auth.uid() then raise exception 'Commande introuvable' using errcode = 'P0002'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if o.status <> 'delivered' then raise exception 'Retour possible seulement après livraison' using errcode = '23514'; end if;
  rule := public.config_resolve('orders.returns', now(), '{}'::jsonb);
  days := (rule.params ->> 'window_days')::integer;
  if rule.id is null or days is null or days < 1 then
    raise exception 'Retours non configurés' using errcode = '23514'; end if;
  select max(created_at) into delivered from public.order_events where order_id = p_order and status = 'delivered';
  if delivered is null or now() > delivered + make_interval(days => days) then
    raise exception 'Délai de retour dépassé' using errcode = '23514'; end if;
  insert into public.order_returns (order_id, requested_by, reason) values (p_order, auth.uid(), p_reason) returning id into rid;
  perform iam.audit('return.requested', 'order', p_order, 'organization',
    (select organization_id from public.stores where id = o.store_id), p_reason, '{}'::jsonb);
  return rid;
exception when unique_violation then
  raise exception 'Un retour existe déjà pour cette commande' using errcode = '23514';
end $$;

create or replace function public.return_decide(p_return uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.order_returns; o public.orders;
begin
  select * into r from public.order_returns where id = p_return for update;
  if r.id is null then raise exception 'Retour introuvable' using errcode = 'P0002'; end if;
  select * into o from public.orders where id = r.order_id;
  if not iam.can_on_store('store.manage', o.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if r.status <> 'requested' then raise exception 'Décision déjà prise' using errcode = '23514'; end if;
  if not p_accept and (p_reason is null or length(btrim(p_reason)) = 0) then
    raise exception 'Motif obligatoire pour un refus' using errcode = '23514'; end if;
  update public.order_returns set status = case when p_accept then 'approved' else 'rejected' end::public.return_status,
    decided_by = auth.uid(), decision_reason = p_reason, decided_at = now() where id = p_return;
  perform iam.audit('return.decided', 'order', r.order_id, 'organization',
    (select organization_id from public.stores where id = o.store_id), p_reason, jsonb_build_object('accepted', p_accept));
end $$;

-- Réception de la marchandise : remise en stock tracée (lot RETOUR), commande « retournée », remboursement simulé.
create or replace function public.return_receive(p_return uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.order_returns; o public.orders; it record; lid uuid;
begin
  select * into r from public.order_returns where id = p_return for update;
  if r.id is null then raise exception 'Retour introuvable' using errcode = 'P0002'; end if;
  select * into o from public.orders where id = r.order_id for update;
  if not iam.can_on_store('store.manage', o.store_id) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if r.status <> 'approved' then raise exception 'Retour non approuvé' using errcode = '23514'; end if;
  for it in select sku_id, quantity from public.order_items where order_id = r.order_id order by sku_id loop
    perform 1 from public.skus where id = it.sku_id for update;
    insert into public.stock_lots (sku_id, lot_code, quantity_on_hand) values (it.sku_id, 'RETOUR', 0)
    on conflict (sku_id, lot_code) do nothing;
    select id into lid from public.stock_lots where sku_id = it.sku_id and lot_code = 'RETOUR' for update;
    update public.stock_lots set quantity_on_hand = quantity_on_hand + it.quantity where id = lid;
    insert into public.inventory_movements (lot_id, delta, kind, reason, actor_id)
    values (lid, it.quantity, 'return', 'retour commande ' || r.order_id, auth.uid());
  end loop;
  update public.order_returns set status = 'received', received_at = now() where id = p_return;
  update public.orders set status = 'returned' where id = r.order_id;
  insert into public.order_events (order_id, status, actor_id, reason)
  values (r.order_id, 'returned', auth.uid(), 'retour reçu — remboursement simulé');
  perform iam.audit('return.received', 'order', r.order_id, 'organization',
    (select organization_id from public.stores where id = o.store_id), null, '{}'::jsonb);
end $$;

revoke all on function public.return_request(uuid, text), public.return_decide(uuid, boolean, text), public.return_receive(uuid) from public, anon;
grant execute on function public.return_request(uuid, text), public.return_decide(uuid, boolean, text), public.return_receive(uuid) to authenticated;
