"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const STATUSES = ["under_review", "validated", "rejected", "suspended"];

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  // Rôles internes : MFA exigée (aal2). Les droits fins et les motifs sont appliqués par les RPC.
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  return { client, back: `/${locale}/dossiers` };
};

export const changeStatus = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const to = String(formData.get("to"));
  if (!STATUSES.includes(to)) redirect(`${back}?erreur=1`);
  const reason = String(formData.get("reason") ?? "").trim();
  const { error } = await client.rpc("set_organization_status", {
    p_org: String(formData.get("org")),
    p_status: to,
    p_reason: reason || null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const reviewDocument = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const accept = String(formData.get("decision")) === "accept";
  const reason = String(formData.get("reason") ?? "").trim();
  const { error } = await client.rpc("document_review", {
    p_doc: String(formData.get("doc")),
    p_accept: accept,
    p_reason: reason || null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};
