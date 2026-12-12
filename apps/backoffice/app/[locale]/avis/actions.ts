"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

/** Masquage d'un avis ou d'une question : droit catalog.moderate, motif obligatoire et journal appliqués par la base. */
export const hide = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const kind = String(formData.get("kind"));
  const reason = String(formData.get("reason") ?? "").trim();
  const { error } =
    kind === "review" || kind === "question"
      ? await client.rpc("feedback_hide", {
          p_kind: kind,
          p_id: String(formData.get("id")),
          p_hidden: true,
          p_reason: reason,
        })
      : { error: true };
  redirect(`/${locale}/avis${error ? "?erreur=1" : ""}`);
};
