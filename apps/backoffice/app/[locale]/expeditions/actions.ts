"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const GATE = async (locale: string) => {
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  return client;
};

/** Affectation d'une commande en préparation à un prestataire actif : logistics.configure, motif et statut sont contrôlés par la base. */
export const assignShipment = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  const client = await GATE(locale);
  const back = `/${locale}/expeditions`;
  const { error } = await client.rpc("shipment_assign", {
    p_order: String(formData.get("order")),
    p_provider: String(formData.get("provider")),
    p_reason: String(formData.get("reason") ?? "").trim(),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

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
