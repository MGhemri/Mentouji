"use server";
import { createHash, randomUUID } from "node:crypto";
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

const KINDS = ["identity", "registration", "tax", "health", "insurance", "other"];
const MIMES = ["application/pdf", "image/jpeg", "image/png"];

const open = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { locale, client, back: `/${locale}/compte` };
};

/**
 * Dépôt d'un justificatif dans le bucket PRIVÉ : enregistrement des métadonnées (droit, type, taille et empreinte contrôlés
 * par la base), puis envoi du fichier à <organisation>/<id>. Si l'envoi échoue, l'enregistrement est retiré (pas de document fantôme).
 */
export const uploadDocument = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const file = formData.get("file");
  const kind = String(formData.get("kind"));
  const org = String(formData.get("org"));
  if (
    !(file instanceof File) ||
    file.size === 0 ||
    !KINDS.includes(kind) ||
    !MIMES.includes(file.type)
  )
    redirect(`${back}?erreur=document`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const id = randomUUID();
  const { error } = await client.rpc("document_register", {
    p_org: org,
    p_kind: kind,
    p_id: id,
    p_mime: file.type,
    p_size: bytes.byteLength,
    p_sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  if (error) redirect(`${back}?erreur=document`);
  const up = await client.storage
    .from("dossiers")
    .upload(`${org}/${id}`, bytes, { contentType: file.type });
  if (up.error) {
    await client.rpc("document_remove", { p_doc: id });
    redirect(`${back}?erreur=document`);
  }
  redirect(back);
};

export const removeDocument = async (formData: FormData) => {
  const { client, back } = await open(formData);
  const { error } = await client.rpc("document_remove", { p_doc: String(formData.get("doc")) });
  redirect(error ? `${back}?erreur=document` : back);
};
