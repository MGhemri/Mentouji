"use server";
import { redirect } from "next/navigation";
import { parseDinarToCentimes } from "@mentouji/domain";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { readChoices } from "../../payment-choices";

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const product = String(formData.get("product"));
  const back = `/${locale}/vendeur/produits/${product}`;
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { client, back, product };
};

// Droits, états du produit et invariants (stock jamais négatif, motif obligatoire) sont appliqués par les RPC.
export const saveSku = async (formData: FormData) => {
  const { client, back, product } = await open(formData);
  const price = parseDinarToCentimes(String(formData.get("price") ?? ""))?.toString() ?? null;
  const audience = String(formData.get("audience"));
  const weight = Number(formData.get("weight"));
  const code = String(formData.get("code") ?? "").trim();
  if (
    !price ||
    !["b2c", "b2b", "both"].includes(audience) ||
    !Number.isInteger(weight) ||
    weight <= 0 ||
    code.length < 1
  )
    redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("sku_upsert", {
    p_product: product,
    p_code: code,
    p_unit: String(formData.get("unit") ?? "").trim() || "unité",
    p_net_weight_g: weight,
    p_price_cents: price,
    p_audience: audience,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const adjustStock = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const delta = Number(formData.get("delta"));
  const reason = String(formData.get("reason") ?? "").trim();
  const lot = String(formData.get("lot") ?? "").trim();
  if (!Number.isInteger(delta) || delta === 0 || reason.length < 2 || lot.length < 1)
    redirect(`${back}?erreur=1`);
  const bestBefore = String(formData.get("best_before") ?? "");
  const { error } = await client.rpc("stock_adjust", {
    p_sku: String(formData.get("sku")),
    p_lot_code: lot,
    p_delta: delta,
    p_best_before: /^\d{4}-\d{2}-\d{2}$/.test(bestBefore) ? bestBefore : null,
    p_reason: reason,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const submitProduct = async (formData: FormData) => {
  const { client, back, product } = await open(formData);
  const { error } = await client.rpc("product_set_status", {
    p_product: product,
    p_to: "submitted",
    p_reason: null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** MOQ, conditionnement et jusqu'à 3 paliers dégressifs (prix saisis en dinars). La cohérence (trous, chevauchements) est validée par la base. */
export const saveRules = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const moq = Number(formData.get("moq"));
  const pack = Number(formData.get("pack"));
  const tiers: { min: number; max: number | null; price_cents: number }[] = [];
  for (const i of [1, 2, 3]) {
    const min = String(formData.get(`min${i}`) ?? "").trim();
    if (min === "") continue;
    const price = parseDinarToCentimes(String(formData.get(`price${i}`) ?? ""));
    const maxRaw = String(formData.get(`max${i}`) ?? "").trim();
    if (
      !price ||
      !Number.isInteger(Number(min)) ||
      (maxRaw !== "" && !Number.isInteger(Number(maxRaw)))
    )
      redirect(`${back}?erreur=1`);
    tiers.push({
      min: Number(min),
      max: maxRaw === "" ? null : Number(maxRaw),
      price_cents: Number(price),
    });
  }
  if (!Number.isInteger(moq) || !Number.isInteger(pack)) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("sku_set_rules", {
    p_sku: String(formData.get("sku")),
    p_moq: moq,
    p_pack: pack,
    p_tiers: tiers,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** Modes de paiement du produit : modifiables à tout moment, quel que soit le statut du produit. */
export const savePayment = async (formData: FormData) => {
  const { client, back, product } = await open(formData);
  const c = readChoices(formData);
  const { error } = await client.rpc("product_payment_choices_set", {
    p_product: product,
    p_use_store: c.useStore,
    p_cod: c.cod,
    p_card: c.card,
    p_baridimob: c.baridimob,
  });
  redirect(error ? `${back}?erreur=1` : back);
};
