-- Documents juridiques : conservation du texte publié (CGU, contrats), avec empreinte vérifiée par la base.
-- Les versions publiées restent immuables (déclencheur existant) ; les anciennes versions sans texte gardent leur empreinte seule.
alter table public.legal_documents add column content text;
alter table public.legal_documents add constraint legal_documents_content_matches_sha
  check (content is null or content_sha256 = encode(sha256(convert_to(content, 'UTF8')), 'hex'));

create or replace function public.legal_document_publish_text(p_kind text, p_locale text, p_title text, p_content text, p_reason text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v integer;
begin
  if auth.uid() is null or not iam.can_global('legal.documents.manage') then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_content is null or length(btrim(p_content)) = 0 then
    raise exception 'Texte obligatoire' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('legal:' || p_kind || p_locale));
  select coalesce(max(version), 0) + 1 into v from public.legal_documents where kind = p_kind and locale = p_locale;
  insert into public.legal_documents (kind, version, locale, title, content_sha256, content, published_by, reason)
  values (p_kind, v, p_locale, p_title, encode(sha256(convert_to(p_content, 'UTF8')), 'hex'), p_content, auth.uid(), p_reason);
  perform iam.audit('legal.document_published', 'legal_document', null, 'global', null, p_reason,
    jsonb_build_object('kind', p_kind, 'locale', p_locale, 'version', v));
  return v;
end $$;
revoke all on function public.legal_document_publish_text(text, text, text, text, text) from public, anon;
grant execute on function public.legal_document_publish_text(text, text, text, text, text) to authenticated;
