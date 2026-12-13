-- Avis vérifiés (acheteur ayant reçu le produit) et questions-réponses. Lecture publique limitée aux colonnes sans identité de l'auteur ;
-- masquage par le back-office (catalog.moderate) avec motif.
create table public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  order_id uuid not null references public.orders (id),
  buyer_id uuid not null references public.profiles (id),
  rating integer not null check (rating between 1 and 5),
  body text not null check (length(btrim(body)) between 3 and 1500),
  hidden boolean not null default false,
  hidden_reason text,
  created_at timestamptz not null default now(),
  unique (product_id, buyer_id)
);
create table public.product_questions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  asker_id uuid not null references public.profiles (id),
  question text not null check (length(btrim(question)) between 3 and 500),
  answer text check (answer is null or length(btrim(answer)) between 1 and 1500),
  answered_at timestamptz,
  hidden boolean not null default false,
  hidden_reason text,
  created_at timestamptz not null default now()
);
alter table public.product_reviews enable row level security;
alter table public.product_questions enable row level security;
create policy reviews_select on public.product_reviews for select to anon, authenticated
  using (not hidden and exists (select 1 from public.products p where p.id = product_id));
create policy questions_select on public.product_questions for select to anon, authenticated
  using (not hidden and exists (select 1 from public.products p where p.id = product_id));
-- Pas d'identité publique : seules ces colonnes sont lisibles.
grant select (id, product_id, rating, body, created_at) on public.product_reviews to anon, authenticated;
grant select (id, product_id, question, answer, answered_at, created_at) on public.product_questions to anon, authenticated;

create or replace function public.product_review_submit(p_product uuid, p_order uuid, p_rating integer, p_body text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.orders o join public.order_items i on i.order_id = o.id join public.skus s on s.id = i.sku_id
    where o.id = p_order and o.buyer_id = auth.uid() and o.status = 'delivered' and s.product_id = p_product
  ) then raise exception 'Avis réservé aux acheteurs ayant reçu le produit' using errcode = '42501'; end if;
  insert into public.product_reviews (product_id, order_id, buyer_id, rating, body) values (p_product, p_order, auth.uid(), p_rating, p_body)
  returning id into rid;
  return rid;
end $$;

create or replace function public.product_question_ask(p_product uuid, p_question text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare qid uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise' using errcode = '42501'; end if;
  if not exists (select 1 from public.products where id = p_product and status = 'active') then
    raise exception 'Produit introuvable' using errcode = 'P0002'; end if;
  if (select count(*) from public.product_questions where asker_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Trop de questions aujourd''hui' using errcode = '23514'; end if;
  insert into public.product_questions (product_id, asker_id, question) values (p_product, auth.uid(), p_question) returning id into qid;
  return qid;
end $$;

create or replace function public.product_question_answer(p_question uuid, p_answer text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.product_questions; st uuid;
begin
  select * into q from public.product_questions where id = p_question for update;
  if q.id is null then raise exception 'Question introuvable' using errcode = 'P0002'; end if;
  select store_id into st from public.products where id = q.product_id;
  if not iam.can_on_store('store.manage', st) then raise exception 'store.manage requis' using errcode = '42501'; end if;
  if p_answer is null or length(btrim(p_answer)) = 0 then raise exception 'Réponse vide' using errcode = '23514'; end if;
  update public.product_questions set answer = btrim(p_answer), answered_at = now() where id = p_question;
end $$;

-- Masquage par le back-office, avec motif et journal.
create or replace function public.feedback_hide(p_kind text, p_id uuid, p_hidden boolean, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not iam.can_global('catalog.moderate') then raise exception 'catalog.moderate requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if p_kind = 'review' then
    update public.product_reviews set hidden = p_hidden, hidden_reason = p_reason where id = p_id;
  elsif p_kind = 'question' then
    update public.product_questions set hidden = p_hidden, hidden_reason = p_reason where id = p_id;
  else raise exception 'Type inconnu' using errcode = '23514'; end if;
  if not found then raise exception 'Introuvable' using errcode = 'P0002'; end if;
  perform iam.audit('feedback.hidden', p_kind, p_id, 'global', null, p_reason, jsonb_build_object('hidden', p_hidden));
end $$;

revoke all on function public.product_review_submit(uuid, uuid, integer, text), public.product_question_ask(uuid, text),
  public.product_question_answer(uuid, text), public.feedback_hide(text, uuid, boolean, text) from public, anon;
grant execute on function public.product_review_submit(uuid, uuid, integer, text), public.product_question_ask(uuid, text),
  public.product_question_answer(uuid, text), public.feedback_hide(text, uuid, boolean, text) to authenticated;
