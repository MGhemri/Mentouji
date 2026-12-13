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
  // Jusqu'à trois lignes ; les lignes vides sont ignorées, les quantités répétées pour un même article sont cumulées.
  const merged = new Map<string, number>();
  for (const i of [1, 2, 3]) {
    const sku = String(formData.get(`sku${i}`) ?? "");
    const raw = String(formData.get(`qty${i}`) ?? "").trim();
    if (!sku || raw === "") continue;
    const qty = Number(raw);
    if (!Number.isInteger(qty) || qty < 1) redirect(`${back}?erreur=1`);
    merged.set(sku, (merged.get(sku) ?? 0) + qty);
  }
  if (merged.size === 0) redirect(`${back}?erreur=1`);
  const { data: offers } = await client
    .from("skus")
    .select("id,products(store_id)")
    .in("id", [...merged.keys()]);
  const stores = new Set(
    ((offers ?? []) as unknown as { products: { store_id: string } }[]).map(
      (o) => o.products.store_id,
    ),
  );
  const store = [...stores][0];
  // Une demande = une boutique (cohérent avec D-V5) ; la base revérifie chaque ligne.
  if (stores.size !== 1 || !store || (offers ?? []).length !== merged.size)
    redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("quote_request", {
    p_org: String(formData.get("org")),
    p_store: store,
    p_lines: [...merged].map(([sku_id, qty]) => ({ sku_id, qty })),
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
