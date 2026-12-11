"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const NEXT = ["picked_up", "in_transit", "delivered", "failed"];

/** Progression d'une expédition : droits (logistics.operate sur l'organisation du prestataire) et transitions appliqués par la base. */
export const advanceShipment = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const back = `/${locale}/expeditions`;
  const to = String(formData.get("to"));
  if (!NEXT.includes(to)) redirect(`${back}?erreur=1`);
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const note = String(formData.get("note") ?? "").trim();
  const { error } = await client.rpc("shipment_set_status", {
    p_shipment: String(formData.get("shipment")),
    p_to: to,
    p_note: note || null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};
