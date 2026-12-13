"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Candidature : les droits, plafonds et validations sont appliqués par la base (RPC) ; ici seulement la transmission. */
export const apply = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const type = String(formData.get("type"));
  const name = String(formData.get("name") ?? "").trim();
  if ((type !== "SELLER" && type !== "BUSINESS") || name.length < 2)
    redirect(`/${locale}/candidature?erreur=1`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { error } = await client.rpc("organization_apply", {
    p_type: type,
    p_name: name,
    p_territory: null,
  });
  redirect(error ? `/${locale}/candidature?erreur=1` : `/${locale}/compte`);
};

export const submitDossier = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  const org = String(formData.get("org"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  await client.rpc("set_organization_status", {
    p_org: org,
    p_status: "submitted",
    p_reason: null,
  });
  redirect(`/${locale}/compte`);
};
