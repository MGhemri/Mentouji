"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const KINDS = ["text", "number", "choice", "yesno"];

/** Définit un attribut de famille : droit config.manage, motif et cohérence du type vérifiés par la base (journalisé). */
export const saveAttribute = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const back = `/${locale}/familles`;
  const get = (n: string) => String(formData.get(n) ?? "").trim();
  const kind = get("kind");
  if (!KINDS.includes(kind)) redirect(`${back}?erreur=1`);
  const options = get("options")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const { error } = await client.rpc("category_attribute_upsert", {
    p_category: get("category"),
    p_key: get("key"),
    p_label_fr: get("label_fr"),
    p_label_ar: get("label_ar"),
    p_hint_fr: get("hint_fr") || null,
    p_hint_ar: get("hint_ar") || null,
    p_kind: kind,
    p_options: kind === "choice" ? options : [],
    p_required: formData.get("required") === "on",
    p_position: Number(get("position")) || 0,
    p_active: formData.get("active") !== null ? formData.get("active") === "on" : true,
    p_reason: get("reason"),
  });
  redirect(error ? `${back}?erreur=1` : back);
};
