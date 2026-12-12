"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Vérification des labels et du badge producteur : droit catalog.moderate, motif au retrait et journal appliqués par la base. */
export const verify = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const back = `/${locale}/producteurs`;
  const { error } = await client.rpc("store_verify", {
    p_store: String(formData.get("store")),
    p_labels: formData.get("labels") === "on",
    p_producer: formData.get("producer") === "on",
    p_reason: String(formData.get("reason") ?? "").trim() || null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};
