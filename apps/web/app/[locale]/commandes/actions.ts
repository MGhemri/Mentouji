"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Les règles (statut, droits, remise en stock, remboursement simulé) sont appliquées par la procédure order_cancel ; ici seulement la transmission.
export const cancelOrder = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const reason =
    String(formData.get("reason") ?? "").trim() || "Annulation demandée par l'acheteur";
  const { error } = await client.rpc("order_cancel", {
    p_order: String(formData.get("order")),
    p_reason: reason,
  });
  redirect(`/${locale}/commandes${error ? "?erreur=1" : ""}`);
};

/** Demande de retour d'une commande livrée : fenêtre, statut et propriété sont contrôlés par la base (règle versionnée). */
export const requestReturn = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { error } = await client.rpc("return_request", {
    p_order: String(formData.get("order")),
    p_reason: String(formData.get("reason") ?? "").trim(),
    p_kind: ["defect", "not_as_described"].includes(String(formData.get("kind")))
      ? String(formData.get("kind"))
      : "change_of_mind",
  });
  redirect(`/${locale}/commandes${error ? "?erreur=retour" : ""}`);
};
