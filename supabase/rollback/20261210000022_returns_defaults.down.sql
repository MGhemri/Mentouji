drop function if exists public.config_propose_return_defaults();
drop function if exists public.return_request(uuid, text, public.return_kind);
alter table public.order_returns drop column if exists kind;
drop type if exists public.return_kind;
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
  if rule.id is null or days is null or days < 1 then raise exception 'Retours non configurés' using errcode = '23514'; end if;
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
revoke all on function public.return_request(uuid, text) from public, anon;
grant execute on function public.return_request(uuid, text) to authenticated;
