"use server";
import { redirect } from "next/navigation";
import { deliveryPriceRows } from "@mentouji/domain";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  return { client, get, back: `/${locale}/livraison` };
};
const done = (back: string, error: unknown) => redirect(error ? `${back}?erreur=1` : back);

/** Qui fixe les prix : société de livraison partenaire ou chaque boutique. config.manage, motif et journal par la base. */
export const setSource = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const source = get("source");
  const { error } = await client.rpc("delivery_config_set", {
    p_source: source,
    p_provider: source === "provider" ? get("provider") || null : null,
    p_reason: get("reason"),
  });
  done(back, error);
};

/** Active ou coupe l'ajout des frais de livraison aux commandes (impossible sans prix saisi). */
export const setMode = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const { error } = await client.rpc("delivery_fee_mode_set", {
    p_on: get("on") === "1",
    p_reason: get("reason"),
  });
  done(back, error);
};

/** Prix par wilaya de la société de livraison partenaire (public et business), saisis en dinars. */
export const saveProviderPrices = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const { data: wilayas } = await client.from("wilayas").select("code");
  const { rows, invalid } = deliveryPriceRows(
    (n) => String(formData.get(n) ?? ""),
    (wilayas ?? []).map((w) => w.code),
  );
  if (invalid > 0) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("delivery_prices_save", {
    p_kind: "provider",
    p_owner: get("provider"),
    p_prices: rows,
  });
  done(back, error);
};
