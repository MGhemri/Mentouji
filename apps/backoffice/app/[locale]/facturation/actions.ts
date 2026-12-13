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
  return { client, back: `/${locale}/facturation` };
};
const done = (back: string, error: unknown): never => redirect(error ? `${back}?erreur=1` : back);

/** Toutes ces actions exigent billing.manage (ou config.manage) et MFA : contrôlé par la base, avec journal d'audit. */
export const proposeBilling = async (formData: FormData) => {
  const { client, back } = await open(formData);
  return done(back, (await client.rpc("config_propose_billing_defaults")).error);
};
export const proposeBusiness = async (formData: FormData) => {
  const { client, back } = await open(formData);
  return done(back, (await client.rpc("config_propose_business_defaults")).error);
};
export const generate = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const month = String(formData.get("month") ?? "");
  if (!/^\d{4}-\d{2}$/.test(month)) redirect(`${back}?erreur=1`);
  return done(back, (await client.rpc("billing_generate", { p_period: `${month}-01` })).error);
};
export const enforce = async (formData: FormData) => {
  const { client, back } = await open(formData);
  return done(back, (await client.rpc("billing_enforce")).error);
};
export const markPaid = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("invoice_mark_paid", {
    p_invoice: String(formData.get("invoice")),
    p_reason: String(formData.get("reason") ?? "").trim(),
  });
  return done(back, error);
};
export const setContract = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("seller_contract_set", {
    p_org: String(formData.get("org")),
    p_reference: String(formData.get("reference") ?? "").trim(),
    p_signed_on: String(formData.get("signed_on")),
    p_active: formData.get("active") === "on",
  });
  return done(back, error);
};
