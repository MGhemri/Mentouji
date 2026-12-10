"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Effacement du compte : confirmation explicite ; les conditions (rôles, organisations) sont vérifiées par la base. */
export const eraseAccount = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  if (formData.get("confirm") !== "on") redirect(`/${locale}/compte?erreur=effacement`);
  const { error } = await client.rpc("account_erase");
  if (error) redirect(`/${locale}/compte?erreur=effacement`);
  await client.auth.signOut({ scope: "global" });
  redirect(`/${locale}/connexion`);
};
