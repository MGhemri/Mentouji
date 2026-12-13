"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const NEXT = ["preparing", "shipped", "delivered"];

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { client, back: `/${locale}/vendeur/commandes`, order: String(formData.get("order")) };
};

/** Progression de la commande : droit store.manage et transitions appliqués par la base. */
export const advance = async (formData: FormData) => {
  const { client, back, order } = await open(formData);
  const to = String(formData.get("to"));
  if (!NEXT.includes(to)) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("order_set_status", {
    p_order: order,
    p_to: to,
    p_reason: "mise à jour par le vendeur",
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** Refus à la livraison (paiement à la livraison) : stock remis, compteur de refus de l'acheteur. */
export const refuseDelivery = async (formData: FormData) => {
  const { client, back, order } = await open(formData);
  const { error } = await client.rpc("order_refuse_delivery", {
    p_order: order,
    p_reason: String(formData.get("reason") ?? "").trim(),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const cancel = async (formData: FormData) => {
  const { client, back, order } = await open(formData);
  const { error } = await client.rpc("order_cancel", {
    p_order: order,
    p_reason: String(formData.get("reason") ?? "").trim() || "annulation par le vendeur",
  });
  redirect(error ? `${back}?erreur=1` : back);
};
