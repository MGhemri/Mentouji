-- Référentiel des 58 wilayas (liste officielle en vigueur) et des communes (à charger depuis la source officielle, jamais saisies à la main ici).
create table public.wilayas (
  code text primary key check (code ~ '^[0-9]{2}$'),
  name_fr text not null unique,
  name_ar text not null unique
);
create table public.communes (
  id uuid primary key default gen_random_uuid(),
  wilaya_code text not null references public.wilayas (code),
  name_fr text not null check (length(btrim(name_fr)) between 1 and 100),
  name_ar text check (name_ar is null or length(btrim(name_ar)) between 1 and 100),
  unique (wilaya_code, name_fr)
);
alter table public.wilayas enable row level security;
alter table public.communes enable row level security;
create policy wilayas_select on public.wilayas for select to anon, authenticated using (true);
create policy communes_select on public.communes for select to anon, authenticated using (true);
grant select on public.wilayas, public.communes to anon, authenticated;

insert into public.wilayas (code, name_fr, name_ar) values
  ('01','Adrar','أدرار'),
  ('02','Chlef','الشلف'),
  ('03','Laghouat','الأغواط'),
  ('04','Oum El Bouaghi','أم البواقي'),
  ('05','Batna','باتنة'),
  ('06','Béjaïa','بجاية'),
  ('07','Biskra','بسكرة'),
  ('08','Béchar','بشار'),
  ('09','Blida','البليدة'),
  ('10','Bouira','البويرة'),
  ('11','Tamanrasset','تمنراست'),
  ('12','Tébessa','تبسة'),
  ('13','Tlemcen','تلمسان'),
  ('14','Tiaret','تيارت'),
  ('15','Tizi Ouzou','تيزي وزو'),
  ('16','Alger','الجزائر'),
  ('17','Djelfa','الجلفة'),
  ('18','Jijel','جيجل'),
  ('19','Sétif','سطيف'),
  ('20','Saïda','سعيدة'),
  ('21','Skikda','سكيكدة'),
  ('22','Sidi Bel Abbès','سيدي بلعباس'),
  ('23','Annaba','عنابة'),
  ('24','Guelma','قالمة'),
  ('25','Constantine','قسنطينة'),
  ('26','Médéa','المدية'),
  ('27','Mostaganem','مستغانم'),
  ('28','M''Sila','المسيلة'),
  ('29','Mascara','معسكر'),
  ('30','Ouargla','ورقلة'),
  ('31','Oran','وهران'),
  ('32','El Bayadh','البيض'),
  ('33','Illizi','إليزي'),
  ('34','Bordj Bou Arréridj','برج بوعريريج'),
  ('35','Boumerdès','بومرداس'),
  ('36','El Tarf','الطارف'),
  ('37','Tindouf','تندوف'),
  ('38','Tissemsilt','تيسمسيلت'),
  ('39','El Oued','الوادي'),
  ('40','Khenchela','خنشلة'),
  ('41','Souk Ahras','سوق أهراس'),
  ('42','Tipaza','تيبازة'),
  ('43','Mila','ميلة'),
  ('44','Aïn Defla','عين الدفلى'),
  ('45','Naâma','النعامة'),
  ('46','Aïn Témouchent','عين تموشنت'),
  ('47','Ghardaïa','غرداية'),
  ('48','Relizane','غليزان'),
  ('49','Timimoun','تيميمون'),
  ('50','Bordj Badji Mokhtar','برج باجي مختار'),
  ('51','Ouled Djellal','أولاد جلال'),
  ('52','Béni Abbès','بني عباس'),
  ('53','In Salah','عين صالح'),
  ('54','In Guezzam','عين قزام'),
  ('55','Touggourt','تقرت'),
  ('56','Djanet','جانت'),
  ('57','El M''Ghair','المغير'),
  ('58','El Menia','المنيعة');

-- Chargement des communes depuis un fichier officiel : tableau JSON [{wilaya_code, name_fr, name_ar}], config.manage, motif, journal.
create or replace function public.communes_import(p_rows jsonb, p_reason text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer := 0; r jsonb;
begin
  if auth.uid() is null or not iam.can_global('config.manage') then raise exception 'config.manage requis' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'Tableau de 2000 communes au plus attendu' using errcode = '23514'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.communes (wilaya_code, name_fr, name_ar) values (r->>'wilaya_code', r->>'name_fr', nullif(r->>'name_ar', ''))
    on conflict (wilaya_code, name_fr) do update set name_ar = excluded.name_ar;
    n := n + 1;
  end loop;
  perform iam.audit('geo.communes_imported', 'communes', null, 'global', null, p_reason, jsonb_build_object('count', n));
  return n;
end $$;
revoke all on function public.communes_import(jsonb, text) from public, anon;
grant execute on function public.communes_import(jsonb, text) to authenticated;
