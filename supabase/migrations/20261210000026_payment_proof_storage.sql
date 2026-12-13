-- Preuves de paiement : bucket PRIVÉ `preuves` (chemin libre enregistré d'abord dans payment_proofs, comme les justificatifs),
-- lecture par l'acheteur, la boutique concernée et le back-office (payment.verify). Retrait d'une preuve en attente par l'acheteur.
-- L'expiration automatique est planifiée toutes les 15 minutes si l'extension pg_cron est disponible (sinon : tâche externe).
create or replace function public.payment_proof_withdraw(p_proof uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.payment_proofs;
begin
  select * into pr from public.payment_proofs where id = p_proof for update;
  if pr.id is null or not exists (select 1 from public.orders o where o.id = pr.order_id and o.buyer_id = auth.uid()) then
    raise exception 'Preuve introuvable' using errcode = 'P0002'; end if;
  if pr.status <> 'pending' then raise exception 'Décision déjà prise' using errcode = '23514'; end if;
  update public.payment_proofs set status = 'rejected', decision_reason = 'retirée par l''acheteur', decided_at = now() where id = p_proof;
end $$;
revoke all on function public.payment_proof_withdraw(uuid) from public, anon;
grant execute on function public.payment_proof_withdraw(uuid) to authenticated;

-- Le vendeur voit les preuves de ses commandes (le paiement lui revient directement).
create policy proofs_select_store on public.payment_proofs for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and iam.can_on_store('store.read', o.store_id)));

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('preuves', 'preuves', false) on conflict (id) do update set public = false;
    execute $p$create policy preuves_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'preuves' and exists (select 1 from public.payment_proofs p join public.orders o on o.id = p.order_id
        where p.storage_path = name and o.buyer_id = auth.uid()))$p$;
    execute $p$create policy preuves_select on storage.objects for select to authenticated
      using (bucket_id = 'preuves' and exists (select 1 from public.payment_proofs p join public.orders o on o.id = p.order_id
        where p.storage_path = name and (o.buyer_id = auth.uid() or iam.can_global('payment.verify') or iam.can_on_store('store.read', o.store_id))))$p$;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mentouji-expire-payments', '*/15 * * * *', 'select public.payment_expire_overdue()');
  end if;
end $$;
