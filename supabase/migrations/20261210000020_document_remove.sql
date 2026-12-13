-- E2 : retrait d'un justificatif par le déposant (document non encore accepté) ; la ligne est conservée (traçabilité), marquée retirée.
create or replace function public.document_remove(p_doc uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.dossier_documents;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select * into d from public.dossier_documents where id = p_doc for update;
  if d.id is null or d.removed_at is not null then raise exception 'Document introuvable' using errcode = 'P0002'; end if;
  if not (d.uploaded_by = auth.uid() or iam.is_org_owner(d.organization_id) or iam.can_on_org('org.members.manage', d.organization_id)) then
    raise exception 'Document introuvable' using errcode = 'P0002'; end if;
  if d.status = 'accepted' then raise exception 'Un document accepté ne peut pas être retiré' using errcode = '23514'; end if;
  update public.dossier_documents set removed_at = now() where id = p_doc;
  perform iam.audit('document.removed', 'document', p_doc, 'organization', d.organization_id, null, '{}'::jsonb);
end $$;
revoke all on function public.document_remove(uuid) from public, anon;
grant execute on function public.document_remove(uuid) to authenticated;
