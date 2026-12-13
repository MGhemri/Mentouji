"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Décision de modération : motif obligatoire, droit catalog.moderate et transition vérifiés par la base (journalisés). */
export const decide = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const back = `/${locale}/moderation`;
  const to = String(formData.get("decision")) === "accept" ? "active" : "rejected";
  const reason = String(formData.get("reason") ?? "").trim();
  if (!reason) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("product_set_status", {
    p_product: String(formData.get("product")),
    p_to: to,
    p_reason: reason,
  });
  redirect(error ? `${back}?erreur=1` : back);
};
