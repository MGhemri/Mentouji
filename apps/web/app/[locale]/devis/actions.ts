"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { client, back: `/${locale}/devis` };
};

// Droits (quote.request), drapeau, organisation validée, offres B2B et expiration sont appliqués par la base.
export const requestQuote = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const qty = Number(formData.get("qty"));
  if (!Number.isInteger(qty) || qty < 1) redirect(`${back}?erreur=1`);
  const sku = String(formData.get("sku"));
  const { data: offer } = await client
    .from("skus")
    .select("products(store_id)")
    .eq("id", sku)
    .maybeSingle();
  const store = (offer as { products: { store_id: string } } | null)?.products.store_id;
  if (!store) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("quote_request", {
    p_org: String(formData.get("org")),
    p_store: store,
    p_lines: [{ sku_id: sku, qty }],
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const acceptQuote = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("quote_accept", {
    p_quote: String(formData.get("quote")),
    p_version: Number(formData.get("version")),
    p_address: String(formData.get("address")),
    p_key: String(formData.get("key") ?? randomUUID()),
  });
  redirect(error ? `${back}?erreur=1` : back.replace("/devis", "/commandes"));
};

export const declineQuote = async (formData: FormData) => {
  const { client, back } = await open(formData);
  await client.rpc("quote_decline", { p_quote: String(formData.get("quote")) });
  redirect(back);
};
