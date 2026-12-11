"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const METHODS = ["cod", "card_cib", "card_edahabia", "baridimob", "transfer"];

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { client, back: `/${locale}/vendeur/paiement` };
};

/** Modes de paiement d'une boutique ou d'un produit : droit store.manage vérifié par la base. */
export const setMethod = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const method = String(formData.get("method"));
  if (!METHODS.includes(method)) redirect(`${back}?erreur=1`);
  const enabled = formData.get("enabled") === "on";
  const product = String(formData.get("product") ?? "");
  const { error } = product
    ? await client.rpc("product_payment_method_set", {
        p_product: product,
        p_method: method,
        p_enabled: enabled,
      })
    : await client.rpc("store_payment_method_set", {
        p_store: String(formData.get("store")),
        p_method: method,
        p_enabled: enabled,
      });
  redirect(error ? `${back}?erreur=1` : back);
};

export const setDeposit = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const raw = String(formData.get("percent") ?? "").trim();
  const { error } = await client.rpc("store_deposit_set", {
    p_store: String(formData.get("store")),
    p_percent: raw === "" ? null : Number(raw),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const setPerishable = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("product_set_perishable", {
    p_product: String(formData.get("product")),
    p_value: formData.get("perishable") === "on",
  });
  redirect(error ? `${back}?erreur=1` : back);
};
