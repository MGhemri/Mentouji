"use server";
import { redirect } from "next/navigation";
import { deliveryPriceRows } from "@mentouji/domain";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

export const saveStorePrices = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const back = `/${locale}/vendeur/livraison`;
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { data: wilayas } = await client.from("wilayas").select("code");
  const { rows, invalid } = deliveryPriceRows(
    (n) => String(formData.get(n) ?? ""),
    (wilayas ?? []).map((w) => w.code),
  );
  if (invalid > 0) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("delivery_prices_save", {
    p_kind: "store",
    p_owner: String(formData.get("store")),
    p_prices: rows,
  });
  redirect(error ? `${back}?erreur=1` : `${back}?ok=1`);
};
