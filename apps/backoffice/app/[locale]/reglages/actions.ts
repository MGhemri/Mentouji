"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { GROUPS, parseField } from "./fields";

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  return { client, back: `/${locale}/reglages` };
};
const groupOf = (formData: FormData) => GROUPS.find((g) => g.key === String(formData.get("key")));
const reasonOf = (formData: FormData, fallback: string) =>
  String(formData.get("reason") ?? "").trim() || fallback;

/** Crée un brouillon (nouvelle version) avec les valeurs saisies, puis affiche l'aperçu avant publication. */
export const saveDraft = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const group = groupOf(formData);
  if (!group) redirect(`${back}?erreur=1`);
  const { data: last } = await client
    .from("config_rule_versions")
    .select("params")
    .eq("rule_key", group.key)
    .order("version", { ascending: false })
    .limit(1);
  const params: Record<string, unknown> = { ...(last?.[0]?.params as Record<string, unknown>) };
  delete params.to_fix;
  for (const f of group.fields) {
    const v = parseField(f, String(formData.get(f.name) ?? ""));
    if (v === undefined) redirect(`${back}?erreur=1`);
    params[f.name] = v;
  }
  const { data, error } = await client.rpc("config_create_draft", {
    p_key: group.key,
    p_scope: "global",
    p_scope_ref: null,
    p_priority: 0,
    p_valid_from: new Date().toISOString(),
    p_valid_to: null,
    p_params: params as never,
    p_reason: reasonOf(formData, "mise à jour des réglages"),
  });
  redirect(error ? `${back}?erreur=1` : `${back}?apercu=${group.key}:${data}`);
};

/** Publication directe : retire la version active remplacée et active la nouvelle (journalisé, motif obligatoire). */
export const publish = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const group = groupOf(formData);
  if (!group) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("config_publish", {
    p_key: group.key,
    p_version: Number(formData.get("version")),
    p_reason: reasonOf(formData, "publication après aperçu"),
  });
  redirect(error ? `${back}?erreur=1` : `${back}?ok=1`);
};

export const discard = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const group = groupOf(formData);
  if (!group) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("config_set_status", {
    p_key: group.key,
    p_version: Number(formData.get("version")),
    p_to: "retired",
    p_reason: reasonOf(formData, "brouillon abandonné"),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** Retour arrière : nouveau brouillon copiant une version antérieure, à publier après aperçu. */
export const rollback = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const group = groupOf(formData);
  if (!group) redirect(`${back}?erreur=1`);
  const { data, error } = await client.rpc("config_rollback", {
    p_key: group.key,
    p_to_version: Number(formData.get("version")),
    p_reason: reasonOf(formData, "retour à une version antérieure"),
  });
  redirect(error ? `${back}?erreur=1` : `${back}?apercu=${group.key}:${data}`);
};
