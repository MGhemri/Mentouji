-- Publication directe atomique (décision Neo : admin et manager publient après aperçu, journalisé, réversible).
-- Active une version brouillon ou validée et retire dans la même transaction la version active qu'elle remplace
-- (même règle, portée et priorité, période chevauchante). Le retour arrière reste une nouvelle version.
create or replace function public.config_publish(p_key text, p_version integer, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.config_rule_versions; o record;
begin
  if auth.uid() is null or not iam.can_global(iam.config_perm(p_key, 'approve')) then
    raise exception 'Permission requise' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Motif obligatoire' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('config:' || p_key));
  select * into r from public.config_rule_versions where rule_key = p_key and version = p_version for update;
  if r.id is null then raise exception 'Version introuvable' using errcode = 'P0002'; end if;
  if r.status not in ('draft', 'validated') then
    raise exception 'Transition % -> active interdite', r.status using errcode = '23514'; end if;
  for o in select * from public.config_rule_versions x
            where x.rule_key = p_key and x.status = 'active' and x.id <> r.id
              and x.scope = r.scope and x.scope_ref is not distinct from r.scope_ref and x.priority = r.priority
              and tstzrange(x.valid_from, x.valid_to) && tstzrange(r.valid_from, r.valid_to) for update loop
    update public.config_rule_versions set status = 'retired' where id = o.id;
    perform iam.audit('config.status_changed', 'config_rule', o.id, 'global', null, p_reason,
      jsonb_build_object('rule_key', p_key, 'version', o.version, 'from', 'active', 'to', 'retired', 'replaced_by', p_version));
  end loop;
  update public.config_rule_versions set status = 'active', approved_by = auth.uid() where id = r.id;
  perform iam.audit('config.status_changed', 'config_rule', r.id, 'global', null, p_reason,
    jsonb_build_object('rule_key', p_key, 'version', p_version, 'from', r.status, 'to', 'active'));
end $$;
revoke all on function public.config_publish(text, integer, text) from public, anon;
grant execute on function public.config_publish(text, integer, text) to authenticated;
