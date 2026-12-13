"use server";
import { createHash, randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Les règles (statut, droits, remise en stock, remboursement simulé) sont appliquées par la procédure order_cancel ; ici seulement la transmission.
export const cancelOrder = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const reason =
    String(formData.get("reason") ?? "").trim() || "Annulation demandée par l'acheteur";
  const { error } = await client.rpc("order_cancel", {
    p_order: String(formData.get("order")),
    p_reason: reason,
  });
  redirect(`/${locale}/commandes${error ? "?erreur=1" : ""}`);
};

/** Demande de retour d'une commande livrée : fenêtre, statut et propriété sont contrôlés par la base (règle versionnée). */
export const requestReturn = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { error } = await client.rpc("return_request", {
    p_order: String(formData.get("order")),
    p_reason: String(formData.get("reason") ?? "").trim(),
    p_kind: ["defect", "not_as_described"].includes(String(formData.get("kind")))
      ? String(formData.get("kind"))
      : "change_of_mind",
  });
  redirect(`/${locale}/commandes${error ? "?erreur=retour" : ""}`);
};

const PROOF_MIMES = ["application/pdf", "image/jpeg", "image/png"];

/** Dépôt d'une preuve de paiement : enregistrement d'abord (la politique de stockage le vérifie), puis envoi dans le bucket privé. */
export const uploadProof = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const back = `/${locale}/commandes`;
  const file = formData.get("file");
  const order = String(formData.get("order"));
  if (!(file instanceof File) || file.size === 0 || !PROOF_MIMES.includes(file.type))
    redirect(`${back}?erreur=preuve`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const path = `${order}/${randomUUID()}`;
  const reg = await client.rpc("payment_proof_register", {
    p_order: order,
    p_path: path,
    p_sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  if (reg.error) redirect(`${back}?erreur=preuve`);
  const up = await client.storage.from("preuves").upload(path, bytes, { contentType: file.type });
  if (up.error) {
    await client.rpc("payment_proof_withdraw", { p_proof: String(reg.data) });
    redirect(`${back}?erreur=preuve`);
  }
  redirect(back);
};

/** Réapprovisionnement : la base remet les lignes au panier selon les règles actuelles et signale celles qu'elle refuse. */
export const reorderOrder = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { data, error } = await client.rpc("order_reorder", {
    p_order: String(formData.get("order")),
  });
  if (error) redirect(`/${locale}/commandes?erreur=reprise`);
  const r = data as { added?: number; skipped?: { sku?: unknown; reason?: unknown }[] } | null;
  const lines = (r?.skipped ?? [])
    .filter((x) => typeof x.sku === "string" && typeof x.reason === "string")
    .slice(0, 10)
    .map((x) => ({ sku: String(x.sku).slice(0, 40), reason: String(x.reason).slice(0, 120) }));
  const detail = lines.length
    ? `&lignes=${Buffer.from(JSON.stringify(lines)).toString("base64url")}`
    : "";
  redirect(`/${locale}/panier?repris=${r?.added ?? 0}&ignores=${r?.skipped?.length ?? 0}${detail}`);
};
