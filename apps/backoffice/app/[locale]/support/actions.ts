"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

export type SupportState =
  { status: "idle" } | { status: "error" } | { status: "ok"; order: Record<string, unknown> };

/** Consultation d'une commande avec coordonnées : motif obligatoire, droit support.read vérifié par la base, accès journalisé. */
export const lookup = async (_prev: SupportState, formData: FormData): Promise<SupportState> => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const reason = String(formData.get("reason") ?? "").trim();
  const order = String(formData.get("order") ?? "").trim();
  if (!reason || !/^[0-9a-f-]{36}$/i.test(order)) return { status: "error" };
  const { data, error } = await client.rpc("support_order", { p_order: order, p_reason: reason });
  if (error || !data || typeof data !== "object") return { status: "error" };
  return { status: "ok", order: data as Record<string, unknown> };
};
