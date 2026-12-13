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
  return {
    client,
    back: `/${locale}/tarifs-b2b`,
    get: (k: string) => String(formData.get(k) ?? "").trim(),
  };
};
/** Pourcentage saisi (« 2,5 ») : vide = effacer ; null si illisible. */
const percent = (raw: string): number | null | "bad" => {
  if (raw === "") return null;
  if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(raw)) return "bad";
  return Number(raw.replace(",", "."));
};

/** Marge minimale que les commerciaux ne peuvent pas franchir (manager ou admin). */
export const setFloors = async (formData: FormData) => {
  const { client, back, get } = await open(formData);
  const s = percent(get("service_min"));
  const c = percent(get("commission_min"));
  if (s === "bad" || c === "bad") redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("b2b_floors_set", {
    p_service_min: s,
    p_commission_min: c,
    p_reason: get("reason"),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

/** Taux d'un client ; les droits (périmètre, plancher) sont vérifiés par la base. */
export const setClientRate = async (formData: FormData) => {
  const { client, back, get } = await open(formData);
  const p = percent(get("percent"));
  if (p === "bad") redirect(`${back}?erreur=1`);
  const { error } = await client.rpc("b2b_client_terms_set", {
    p_org: get("org"),
    p_percent: p,
    p_reason: get("reason"),
  });
  redirect(error ? `${back}?erreur=1` : back);
};
