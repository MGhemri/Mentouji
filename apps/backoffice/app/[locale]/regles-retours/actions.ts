"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const KEY = "orders.returns";
const KINDS = ["change_of_mind", "defect", "not_as_described"];

const GATE = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  return { client, back: `/${locale}/regles-retours` };
};

/** Propose les valeurs par défaut (brouillons) : l'activation exige un second administrateur. */
export const proposeDefaults = async (formData: FormData) => {
  const { client, back } = await GATE(formData);
  const { error } = await client.rpc("config_propose_return_defaults");
  redirect(error ? `${back}?erreur=1` : back);
};

/** Nouvelle version de la règle de retour (brouillon) : fenêtre en jours, natures acceptées, portée B2C ou B2B. */
export const draftRule = async (formData: FormData) => {
  const { client, back } = await GATE(formData);
  const scope = String(formData.get("scope"));
  const days = Number(formData.get("window_days"));
  const kinds = formData
    .getAll("kinds")
    .map(String)
    .filter((k) => KINDS.includes(k));
  if (
    !["b2c", "b2b", "global"].includes(scope) ||
    !Number.isInteger(days) ||
    days < 1 ||
    kinds.length === 0
  )
    redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("config_create_draft", {
    p_key: KEY,
    p_scope: scope,
    p_scope_ref: null,
    p_priority: 0,
    p_valid_from: new Date().toISOString(),
    p_valid_to: null,
    p_params: { window_days: days, defect_window_days: days, allowed_kinds: kinds },
    p_reason: String(formData.get("reason") ?? "").trim() || "mise à jour de la règle de retour",
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** Validation puis activation (le second administrateur doit différer de l'auteur : contrôlé par la base). */
export const proposePaymentDefaults = async (formData: FormData) => {
  const { client, back } = await GATE(formData);
  const { error } = await client.rpc("config_propose_payment_defaults");
  redirect(error ? `${back}?erreur=1` : back);
};

export const setRuleStatus = async (formData: FormData) => {
  const { client, back } = await GATE(formData);
  const to = String(formData.get("to"));
  if (!["validated", "active", "retired"].includes(to)) redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("config_set_status", {
    p_key: String(formData.get("key")) === "orders.payment" ? "orders.payment" : KEY,
    p_version: Number(formData.get("version")),
    p_to: to,
    p_reason: String(formData.get("reason") ?? "").trim() || "revue des règles de retour",
  });
  redirect(error ? `${back}?erreur=1` : back);
};
