"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Création de produit : droits (store.manage), organisation validée et catégorie active sont vérifiés par la RPC. */
export const createProduct = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const back = `/${locale}/vendeur/produits`;
  const store = String(formData.get("store"));
  const category = String(formData.get("category"));
  const nameFr = String(formData.get("name_fr") ?? "").trim();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  if (nameFr.length < 2) redirect(`${back}?erreur=1`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { error } = await client.rpc("product_create", {
    p_store: store,
    p_category: category,
    p_name_fr: nameFr,
    p_name_ar: nameAr || null,
    p_description_fr: null,
    p_description_ar: null,
    p_origin: null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};
