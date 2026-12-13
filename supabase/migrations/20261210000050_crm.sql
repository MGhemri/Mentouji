-- CRM commercial : prospects (producteurs ou entreprises à recruter) suivis par les commerciaux. Permission crm.manage (COMMERCIAL, MANAGER, ADMIN).
-- Un commercial ne voit que ses prospects ; manager et admin voient tout et réaffectent. Notes immuables. Aucune donnée de contact structurée :
-- le champ « contact » est un texte libre à l'usage de l'équipe, jamais exposé hors CRM.
insert into public.permissions (key, description) values ('crm.manage', 'Suivre et faire avancer les prospects commerciaux');
insert into public.role_permissions (role, permission) values
  ('COMMERCIAL', 'crm.manage'), ('MANAGER', 'crm.manage'), ('ADMIN', 'crm.manage');

create type public.crm_stage as enum ('new', 'contacted', 'meeting', 'onboarding', 'won', 'lost');
create table public.crm_prospects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 150),
  kind text not null check (kind in ('seller', 'business_buyer')),
  wilaya_code text references public.wilayas (code),
  contact text check (contact is null or length(contact) <= 300),
  stage public.crm_stage not null default 'new',
  owner_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.crm_notes (
  id bigint generated always as identity primary key,
  prospect_id uuid not null references public.crm_prospects (id) on delete cascade,
  author_id uuid not null references public.profiles (id),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create trigger crm_notes_immutable before update or delete on public.crm_notes
  for each row execute function iam.forbid_change();
create index crm_prospects_owner_idx on public.crm_prospects (owner_id);
create index crm_notes_prospect_idx on public.crm_notes (prospect_id);
alter table public.crm_prospects enable row level security;
alter table public.crm_notes enable row level security;
create or replace function iam.crm_sees(p_owner uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select iam.can_global('crm.manage') and (p_owner = auth.uid() or iam.can_global('crm.all'));
$$;
insert into public.permissions (key, description) values ('crm.all', 'Voir et réaffecter tous les prospects');
insert into public.role_permissions (role, permission) values ('MANAGER', 'crm.all'), ('ADMIN', 'crm.all');
create policy crm_prospects_select on public.crm_prospects for select to authenticated using (iam.crm_sees(owner_id));
create policy crm_notes_select on public.crm_notes for select to authenticated
  using (exists (select 1 from public.crm_prospects p where p.id = prospect_id and iam.crm_sees(p.owner_id)));
grant select on public.crm_prospects, public.crm_notes to authenticated;

create or replace function public.crm_prospect_add(p_name text, p_kind text, p_wilaya text, p_contact text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid;
begin
  if not iam.can_global('crm.manage') then raise exception 'Droit requis' using errcode = '42501'; end if;
  insert into public.crm_prospects (name, kind, wilaya_code, contact, owner_id)
  values (btrim(p_name), p_kind, p_wilaya, nullif(btrim(coalesce(p_contact, '')), ''), auth.uid()) returning id into pid;
  perform iam.audit('crm.prospect_added', 'crm_prospect', pid, 'global', null, null, '{}'::jsonb);
  return pid;
end $$;

create or replace function public.crm_prospect_move(p_prospect uuid, p_stage public.crm_stage)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.crm_prospects;
begin
  select * into p from public.crm_prospects where id = p_prospect for update;
  if p.id is null or not iam.crm_sees(p.owner_id) then raise exception 'Prospect introuvable' using errcode = 'P0002'; end if;
  update public.crm_prospects set stage = p_stage, updated_at = now() where id = p_prospect;
  perform iam.audit('crm.prospect_moved', 'crm_prospect', p_prospect, 'global', null, null, jsonb_build_object('from', p.stage, 'to', p_stage));
end $$;

create or replace function public.crm_note_add(p_prospect uuid, p_body text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.crm_prospects;
begin
  select * into p from public.crm_prospects where id = p_prospect;
  if p.id is null or not iam.crm_sees(p.owner_id) then raise exception 'Prospect introuvable' using errcode = 'P0002'; end if;
  insert into public.crm_notes (prospect_id, author_id, body) values (p_prospect, auth.uid(), btrim(p_body));
  update public.crm_prospects set updated_at = now() where id = p_prospect;
end $$;

create or replace function public.crm_prospect_assign(p_prospect uuid, p_owner uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_global('crm.all') then raise exception 'Droit requis' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Motif requis' using errcode = '23514'; end if;
  if not exists (select 1 from public.role_assignments ra where ra.user_id = p_owner and ra.revoked_at is null
                 and ra.role in ('COMMERCIAL', 'MANAGER', 'ADMIN')) then
    raise exception 'Le responsable doit être un commercial, un manager ou un admin' using errcode = '23514'; end if;
  update public.crm_prospects set owner_id = p_owner, updated_at = now() where id = p_prospect;
  if not found then raise exception 'Prospect introuvable' using errcode = 'P0002'; end if;
  perform iam.audit('crm.prospect_assigned', 'crm_prospect', p_prospect, 'global', null, p_reason, jsonb_build_object('owner', p_owner));
end $$;
revoke all on function public.crm_prospect_add(text, text, text, text), public.crm_prospect_move(uuid, public.crm_stage),
  public.crm_note_add(uuid, text), public.crm_prospect_assign(uuid, uuid, text) from public, anon;
grant execute on function public.crm_prospect_add(text, text, text, text), public.crm_prospect_move(uuid, public.crm_stage),
  public.crm_note_add(uuid, text), public.crm_prospect_assign(uuid, uuid, text) to authenticated;
revoke all on function iam.crm_sees(uuid) from public, anon;
grant execute on function iam.crm_sees(uuid) to authenticated;
