"use server";
import { redirect } from "next/navigation";
import { parseDinarToCentimes } from "@mentouji/domain";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Réponse à une demande : un prix par ligne (en dinars) et une date de validité ; chaque envoi crée une nouvelle version côté base. */
export const sendQuote = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const back = `/${locale}/vendeur/devis`;
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const skus = formData.getAll("sku").map(String);
  const prices = formData.getAll("price").map((v) => parseDinarToCentimes(String(v)));
  const days = Number(formData.get("days"));
  if (
    skus.length === 0 ||
    skus.length !== prices.length ||
    prices.some((p) => !p) ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 90
  )
    redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("quote_send", {
    p_quote: String(formData.get("quote")),
    p_prices: Object.fromEntries(skus.map((sku, i) => [sku, Number(prices[i])])),
    p_valid_until: new Date(Date.now() + days * 86400000).toISOString(),
  });
  redirect(error ? `${back}?erreur=1` : back);
};
