"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

export type EnrollState = { factorId?: string; secret?: string; uri?: string; error?: boolean };

const session = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const client = await serverSupabaseFromRequest();
  // L'inscription du second facteur exige d'être connecté (aal1) ; jamais d'accès anonyme.
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  return { locale, client };
};

/** Crée un facteur TOTP (le secret n'est renvoyé qu'une fois, pour être saisi dans l'application d'authentification). */
export const enrollTotp = async (_prev: EnrollState, formData: FormData): Promise<EnrollState> => {
  const { client } = await session(formData);
  const { data: factors } = await client.auth.mfa.listFactors();
  // Un facteur jamais confirmé est remplacé : il ne protège rien et bloquerait une nouvelle inscription.
  for (const f of factors?.all ?? [])
    if (f.factor_type === "totp" && f.status === "unverified")
      await client.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await client.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Mentouji ${Date.now()}`,
  });
  if (error || !data) return { error: true };
  return { factorId: data.id, secret: data.totp.secret, uri: data.totp.uri };
};

/** Défi + vérification du code à 6 chiffres : la session passe en aal2 (cookie renouvelé), sinon retour avec erreur. */
export const verifyTotp = async (formData: FormData) => {
  const { locale, client } = await session(formData);
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  const factorId = String(formData.get("factor") ?? "");
  if (!/^\d{6}$/.test(code) || !factorId) redirect(`/${locale}/mfa?erreur=1`);
  const { data: challenge, error } = await client.auth.mfa.challenge({ factorId });
  if (error || !challenge) redirect(`/${locale}/mfa?erreur=1`);
  const { error: verr } = await client.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code,
  });
  if (verr) redirect(`/${locale}/mfa?erreur=1`);
  redirect(`/${locale}`);
};
