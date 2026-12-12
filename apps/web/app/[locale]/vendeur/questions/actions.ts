"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Réponse publique à une question ; le droit store.manage sur la boutique est vérifié par la base. */
export const answerQuestion = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { error } = await client.rpc("product_question_answer", {
    p_question: String(formData.get("question")),
    p_answer: String(formData.get("answer") ?? ""),
  });
  redirect(`/${locale}/vendeur/questions${error ? "?erreur=1" : ""}`);
};
