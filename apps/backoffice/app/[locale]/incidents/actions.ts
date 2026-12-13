"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const KINDS = ["recipient_absent", "wrong_address", "damaged", "delayed", "refused", "other"];
const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  return { client, back: `/${locale}/incidents` };
};

/** Signalement d'un incident sur une expédition : droit du prestataire ou de l'acheteur vérifié par la base. */
export const reportIncident = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const kind = String(formData.get("kind"));
  if (!KINDS.includes(kind)) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("shipment_incident_report", {
    p_shipment: String(formData.get("shipment")),
    p_kind: kind,
    p_description: String(formData.get("description") ?? ""),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** Résolution par l'administration logistique : résolution obligatoire, une seule fois, journalisée. */
export const resolveIncident = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("shipment_incident_resolve", {
    p_incident: String(formData.get("incident")),
    p_resolution: String(formData.get("resolution") ?? ""),
  });
  redirect(error ? `${back}?erreur=1` : back);
};
