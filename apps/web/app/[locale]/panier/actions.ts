"use server";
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
  return { client, back: `/${locale}/panier` };
};

// Règles (mono-boutique, audience, stock, paiement simulé) appliquées par les RPC ; ici seulement la transmission.
export const setItem = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const qty = Number(formData.get("quantity"));
  if (!Number.isInteger(qty) || qty < 0 || qty > 999) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("cart_set_item", {
    p_sku: String(formData.get("sku")),
    p_quantity: qty,
  });
  redirect(error ? `${back}?erreur=${/mono-boutique/.test(error.message) ? "2" : "1"}` : back);
};

export const addAddress = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  // Wilaya (code) + commune choisies dans le référentiel, validées par la base ; saisie libre de la ville seulement si les communes sont indisponibles.
  const { error } = f("commune")
    ? await client.rpc("address_save", {
        p_label: f("label"),
        p_recipient: f("recipient"),
        p_line1: f("line1"),
        p_wilaya: f("wilaya"),
        p_commune: f("commune"),
      })
    : await client.rpc("address_upsert", {
        p_label: f("label"),
        p_recipient: f("recipient"),
        p_line1: f("line1"),
        p_city: f("city"),
        p_wilaya: f("wilaya"),
      });
  redirect(error ? `${back}?erreur=1` : back);
};

/** La clé d'idempotence vient du formulaire (générée au rendu) : un double clic ou un rechargement ne crée qu'une commande. */
export const checkout = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const key = String(formData.get("key"));
  if (key.length < 8) redirect(`${back}?erreur=1`);
  const method = String(formData.get("method") ?? "");
  const { error } = method
    ? await client.rpc("checkout_with_payment", {
        p_address: String(formData.get("address")),
        p_key: key,
        p_method: method,
      })
    : await client.rpc("checkout_simulated", {
        p_address: String(formData.get("address")),
        p_key: key,
      });
  redirect(error ? `${back}?erreur=1` : `${back.replace("/panier", "/commandes")}`);
};
