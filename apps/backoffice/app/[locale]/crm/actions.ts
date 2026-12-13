"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  return { client, back: `/${locale}/crm` };
};
const done = (back: string, error: unknown) => redirect(error ? `${back}?erreur=1` : back);

export const addProspect = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("crm_prospect_add", {
    p_name: String(formData.get("name") ?? ""),
    p_kind: String(formData.get("kind") ?? ""),
    p_wilaya: String(formData.get("wilaya") ?? "") || null,
    p_contact: String(formData.get("contact") ?? "") || null,
  });
  done(back, error);
};

export const moveProspect = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("crm_prospect_move", {
    p_prospect: String(formData.get("prospect")),
    p_stage: String(formData.get("stage")),
  });
  done(back, error);
};

export const noteProspect = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("crm_note_add", {
    p_prospect: String(formData.get("prospect")),
    p_body: String(formData.get("body") ?? ""),
  });
  done(back, error);
};
