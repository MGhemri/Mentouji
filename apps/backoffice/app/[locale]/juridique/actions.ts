"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const KINDS = ["cgu", "cgv", "seller_contract", "business_contract", "privacy"];

/** Publie une nouvelle version d'un document juridique (droit legal.documents.manage vérifié par la base ; version immuable, journalisée). */
export const publish = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const back = `/${locale}/juridique`;
  const kind = String(formData.get("kind"));
  const docLocale = String(formData.get("doc_locale"));
  const title = String(formData.get("title") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  const content = String(formData.get("content") ?? "");
  if (!KINDS.includes(kind) || !isLocale(docLocale) || !title || !reason || !content.trim())
    redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("legal_document_publish_text", {
    p_kind: kind,
    p_locale: docLocale,
    p_title: title,
    p_content: content,
    p_reason: reason,
  });
  redirect(error ? `${back}?erreur=1` : back);
};
