"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { STEPS, readStep } from "./steps";

/** Enregistre un volet de la boutique (brouillon) puis passe au suivant ; droits et limites sont appliqués par la base. */
export const saveStep = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const store = String(formData.get("store"));
  const idx = STEPS.findIndex((s) => s.id === String(formData.get("step")));
  const here = `/${locale}/vendeur/boutique?store=${store}&etape=${idx + 1}`;
  if (idx < 0) redirect(`/${locale}/vendeur/boutique?erreur=1`);
  const step = STEPS[idx]!;
  const values = readStep(step, (n) => (formData.get(n) === null ? null : String(formData.get(n))));
  if (!values) redirect(`${here}&erreur=1`);
  let failed = false;
  if (step.id === "contact") {
    const { error } = await client.rpc("store_phone_set", {
      p_store: store,
      p_phone: values.phone,
    });
    failed = Boolean(error);
  }
  const patch = { ...values };
  delete patch.phone;
  const saved = await client.rpc("store_profile_save", {
    p_store: store,
    p_patch: patch,
    p_step: step.id,
  });
  failed = failed || Boolean(saved.error);
  if (failed) redirect(`${here}&erreur=1`);
  const next = Math.min(idx + 2, STEPS.length);
  redirect(
    `/${locale}/vendeur/boutique?store=${store}&etape=${next}${idx + 1 === STEPS.length ? "&fini=1" : ""}`,
  );
};
