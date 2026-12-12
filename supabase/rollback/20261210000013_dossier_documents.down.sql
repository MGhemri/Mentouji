-- Retour arrière de 20261210000013 (supprimer d'abord les objets du bucket « dossiers » côté Storage).
drop function if exists public.document_review(uuid, boolean, text);
drop function if exists public.document_register(uuid, public.document_kind, uuid, text, bigint, text);
drop table if exists public.dossier_documents;
drop type if exists public.document_status, public.document_kind;
delete from public.iam_settings where key = 'max_document_bytes';
