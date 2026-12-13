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
  return { client, back: `/${locale}/aide` };
};

export const openTicket = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const order = String(formData.get("order") ?? "");
  const { error } = await client.rpc("ticket_open", {
    p_subject: String(formData.get("subject") ?? ""),
    p_body: String(formData.get("body") ?? ""),
    p_order: order === "" ? null : order,
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const replyTicket = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("ticket_reply", {
    p_ticket: String(formData.get("ticket")),
    p_body: String(formData.get("body") ?? ""),
  });
  redirect(error ? `${back}?erreur=1` : back);
};

export const closeTicket = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("ticket_close", { p_ticket: String(formData.get("ticket")) });
  redirect(error ? `${back}?erreur=1` : back);
};
