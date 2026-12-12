drop function if exists public.payment_proof_withdraw(uuid);
drop policy if exists proofs_select_store on public.payment_proofs;
do $$ begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists preuves_insert on storage.objects;
    drop policy if exists preuves_select on storage.objects;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.unschedule('mentouji-expire-payments'); end if;
end $$;
