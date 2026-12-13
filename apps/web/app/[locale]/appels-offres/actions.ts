"use server";
import { redirect } from "next/navigation";
import { parseDinarToCentimes } from "@mentouji/domain";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  return { client, get, back: `/${locale}/appels-offres` };
};

// Droits, drapeau, organisation validée, échéance et unicité des réponses sont appliqués par la base.
export const publishRfq = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const deadline = new Date(`${get("deadline")}T23:59:59Z`);
  if (Number.isNaN(deadline.getTime())) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("rfq_publish", {
    p_org: get("org"),
    p_title: get("title"),
    p_details: get("details") || null,
    p_qty: Number(get("quantity")),
    p_unit: get("unit"),
    p_deadline: deadline.toISOString(),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const respondRfq = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const price = parseDinarToCentimes(get("price"));
  if (!price) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("rfq_respond", {
    p_rfq: get("rfq"),
    p_store: get("store"),
    p_price_cents: price.toString(),
    p_lead_days: Number(get("lead")),
    p_note: get("note") || null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const awardRfq = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const { error } = await client.rpc("rfq_award", {
    p_rfq: get("rfq"),
    p_response: get("response"),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const closeRfq = async (formData: FormData) => {
  const { client, get, back } = await open(formData);
  const { error } = await client.rpc("rfq_close", { p_rfq: get("rfq") });
  redirect(error ? `${back}?erreur=1` : back);
};
