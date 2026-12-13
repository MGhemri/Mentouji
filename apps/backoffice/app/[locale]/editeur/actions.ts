"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Mise à jour d'un champ éditeur : droit config.manage, motif et validation sont contrôlés par la base (journal d'audit). */
export const saveField = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const { error } = await client.rpc("publisher_set", {
    p_key: String(formData.get("key")),
    p_value: String(formData.get("value") ?? ""),
    p_reason:
      String(formData.get("reason") ?? "").trim() || "mise à jour des informations de l'éditeur",
  });
  redirect(`/${locale}/editeur${error ? "?erreur=1" : ""}`);
};
