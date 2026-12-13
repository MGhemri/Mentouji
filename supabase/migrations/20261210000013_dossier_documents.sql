-- E2.1 : justificatifs de dossier (IAM-02, NFR-03). Les fichiers vivent dans un bucket PRIVÉ ; la base ne garde que les
-- métadonnées et le contrôle d'accès. Taille maximale lue dans les réglages (pas en dur) ; types de fichier en liste blanche.
insert into public.iam_settings (key, int_value) values ('max_document_bytes', 10485760);

create type public.document_kind as enum ('identity', 'registration', 'tax', 'health', 'insurance', 'other');
create type public.document_status as enum ('pending', 'accepted', 'rejected');
create table public.dossier_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind public.document_kind not null,
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes bigint not null check (size_bytes > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null references public.profiles (id),
  status public.document_status not null default 'pending',
  review_reason text,
  reviewed_by uuid references public.profiles (id),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  check (storage_path = organization_id::text || '/' || id::text)
);
alter table public.dossier_documents enable row level security;
create policy documents_select on public.dossier_documents for select to authenticated
  using (iam.is_org_owner(organization_id) or iam.can_on_org('org.read', organization_id));
grant select on public.dossier_documents to authenticated;

create or replace function public.document_register(p_org uuid, p_kind public.document_kind, p_id uuid, p_mime text, p_size bigint, p_sha256 text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare st public.dossier_status; max_bytes integer;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  select status into st from public.organizations where id = p_org;
  if st is null then raise exception 'Organisation introuvable' using errcode = 'P0002'; end if;
  if not (iam.is_org_owner(p_org) or iam.can_on_org('org.members.manage', p_org)) then
    raise exception 'Droit requis sur l''organisation' using errcode = '42501'; end if;
  if st = 'suspended' then raise exception 'Organisation suspendue' using errcode = '23514'; end if;
  select int_value into max_bytes from public.iam_settings where key = 'max_document_bytes';
  if p_size > coalesce(max_bytes, 10485760) then raise exception 'Fichier trop volumineux' using errcode = '23514'; end if;
  insert into public.dossier_documents (id, organization_id, kind, storage_path, mime_type, size_bytes, sha256, uploaded_by)
  values (p_id, p_org, p_kind, p_org::text || '/' || p_id::text, p_mime, p_size, p_sha256, auth.uid());
  perform iam.audit('document.registered', 'document', p_id, 'organization', p_org, null, jsonb_build_object('kind', p_kind));
  return p_id;
end $$;

create or replace function public.document_review(p_doc uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.dossier_documents;
begin
  select * into d from public.dossier_documents where id = p_doc for update;
  if d.id is null then raise exception 'Document introuvable' using errcode = 'P0002'; end if;
  if not iam.can_on_org('dossier.prepare', d.organization_id) then raise exception 'dossier.prepare requis' using errcode = '42501'; end if;
  if not p_accept and (p_reason is null or length(btrim(p_reason)) = 0) then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  update public.dossier_documents set status = case when p_accept then 'accepted' else 'rejected' end::public.document_status,
    review_reason = p_reason, reviewed_by = auth.uid() where id = p_doc;
  perform iam.audit('document.reviewed', 'document', p_doc, 'organization', d.organization_id, p_reason, jsonb_build_object('accepted', p_accept));
end $$;

revoke all on function public.document_register(uuid, public.document_kind, uuid, text, bigint, text),
  public.document_review(uuid, boolean, text) from public, anon;
grant execute on function public.document_register(uuid, public.document_kind, uuid, text, bigint, text),
  public.document_review(uuid, boolean, text) to authenticated;

-- Stockage (Supabase Storage) : bucket PRIVÉ ; lecture/écriture limitées au dossier de l'organisation (chemin <org>/<id>),
-- jamais d'URL publique. Ignoré sur une base sans schéma storage (tests PostgreSQL nus).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('dossiers', 'dossiers', false) on conflict (id) do update set public = false;
    execute $p$create policy dossiers_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'dossiers' and exists (select 1 from public.dossier_documents d
        where d.storage_path = name and d.uploaded_by = auth.uid()))$p$;
    execute $p$create policy dossiers_select on storage.objects for select to authenticated
      using (bucket_id = 'dossiers' and exists (select 1 from public.dossier_documents d
        where d.storage_path = name and (iam.is_org_owner(d.organization_id) or iam.can_on_org('org.read', d.organization_id))))$p$;
  end if;
end $$;
