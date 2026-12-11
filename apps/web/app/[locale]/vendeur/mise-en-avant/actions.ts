"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Achat de la mise en avant (store.manage vérifié par la base) ; facturé sur la facture mensuelle, jamais encaissé ici. */
export const buyFeatured = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const back = `/${locale}/vendeur/mise-en-avant`;
  const months = Number(formData.get("months"));
  if (!Number.isInteger(months) || months < 1 || months > 12) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("store_feature_buy", {
    p_store: String(formData.get("store")),
    p_months: months,
  });
  redirect(error ? `${back}?erreur=1` : `${back}?ok=1`);
};
