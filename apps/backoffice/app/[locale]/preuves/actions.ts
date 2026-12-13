"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Décision sur une preuve de paiement : droit payment.verify et motif du refus sont contrôlés par la base (journal d'audit). */
export const decideProof = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const { error } = await client.rpc("payment_proof_decide", {
    p_proof: String(formData.get("proof")),
    p_accept: formData.get("decision") === "accept",
    p_reason: String(formData.get("reason") ?? "").trim() || null,
  });
  redirect(`/${locale}/preuves${error ? "?erreur=1" : ""}`);
};
