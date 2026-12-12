"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { client, back: `/${locale}/vendeur/retours` };
};

// Droits (store.manage), statuts, remise en stock et remboursement simulé sont appliqués par la base.
export const decideReturn = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("return_decide", {
    p_return: String(formData.get("return")),
    p_accept: String(formData.get("decision")) === "accept",
    p_reason: String(formData.get("reason") ?? "").trim() || null,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const receiveReturn = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("return_receive", {
    p_return: String(formData.get("return")),
  });
  redirect(error ? `${back}?erreur=1` : back);
};
