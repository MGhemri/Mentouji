"use server";
import { redirect } from "next/navigation";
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

/** Zone de livraison (liste de wilayas) : config.manage, motif et journal appliqués par la base. */
export const saveZone = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const wilayas = get("wilayas")
    .split(",")
    .map((w) => w.trim())
    .filter(Boolean);
  const { error } = await client.rpc("delivery_zone_upsert", {
    p_name: get("name"),
    p_wilayas: wilayas,
    p_active: formData.get("active") === "on",
    p_reason: get("reason"),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** Tranche de poids d'une zone : le montant est saisi par le propriétaire, jamais fixé par défaut. */
export const saveBand = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const fee = get("fee_da").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(fee)) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("delivery_band_upsert", {
    p_zone: get("zone"),
    p_from: Number(get("from")),
    p_to: Number(get("to")),
    p_fee_cents: String(Math.round(Number(fee) * 100)),
    p_reason: get("reason"),
  });
  redirect(error ? `${back}?erreur=1` : back);
};
