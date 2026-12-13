-- Retire les objets de 0034. Les fonctions modifiées (grant_role, revoke_role, invoice_mark_paid, product_set_status,
-- validate_role_assignment, is_internal) et les politiques de lecture sont à restaurer depuis les migrations d'origine.
drop function if exists public.accounting_journal(timestamptz, timestamptz), public.accounting_export(date),
  public.return_arbitrate(uuid, boolean, text), public.legal_document_publish(text, text, text, text, text),
  public.support_order(uuid, text);
drop table if exists public.legal_documents;
delete from public.role_permissions where permission in ('accounting.read','accounting.journal','accounting.export','billing.record_payment','legal.read','legal.decide','legal.documents.manage','support.read','catalog.moderate');
delete from public.permissions where key in ('accounting.read','accounting.journal','accounting.export','billing.record_payment','legal.read','legal.decide','legal.documents.manage','support.read','catalog.moderate');
