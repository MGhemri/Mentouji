-- Les valeurs d'enum (awaiting_payment, refused) ne sont pas retirables sans recréer le type : laissées inertes.
drop function if exists public.config_propose_payment_defaults();
drop function if exists public.order_refuse_delivery(uuid, text);
drop function if exists public.payment_expire_overdue();
drop function if exists public.payment_proof_decide(uuid, boolean, text);
drop function if exists public.payment_proof_register(uuid, text, text);
drop table if exists public.payment_proofs;
drop type if exists public.proof_status;
drop function if exists public.checkout_with_payment(uuid, text, public.payment_method);
drop function if exists iam.order_restock(uuid, text);
drop function if exists iam.method_allowed(uuid, uuid, public.payment_method);
drop function if exists public.store_deposit_set(uuid, integer);
drop table if exists public.store_payment_policy;
drop function if exists public.product_payment_method_set(uuid, public.payment_method, boolean);
drop table if exists public.product_payment_methods;
delete from public.role_permissions where permission = 'payment.verify';
delete from public.permissions where key = 'payment.verify';
alter table public.orders drop column if exists payment_due_at, drop column if exists deposit_cents, drop column if exists payment_method;
