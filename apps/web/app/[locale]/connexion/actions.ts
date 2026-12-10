"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { requestPasswordReset, signInWithPassword } from "@mentouji/auth-ssr/next";

// Limites de sécurité (anti force brute) : paramétrables par l'environnement, jamais des règles commerciales.
const num = (v: string | undefined, d: number) =>
  v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d;
const loginRule = () => ({
  limit: num(process.env.AUTH_LOGIN_LIMIT, 5),
  windowMs: num(process.env.AUTH_LOGIN_WINDOW_SECONDS, 300) * 1000,
});
const resetRule = () => ({
  limit: num(process.env.AUTH_RESET_LIMIT, 3),
  windowMs: num(process.env.AUTH_RESET_WINDOW_SECONDS, 3600) * 1000,
});

export const login = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect(`/${locale}/connexion?erreur=invalide`);
  let result: Awaited<ReturnType<typeof signInWithPassword>>;
  try {
    result = await signInWithPassword({ email, password }, loginRule());
  } catch {
    redirect(`/${locale}/connexion?erreur=indisponible`);
  }
  if (!result.ok)
    redirect(
      `/${locale}/connexion?erreur=${result.reason === "rate_limited" ? "debit" : "invalide"}`,
    );
  redirect(`/${locale}`);
};

export const reset = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/connexion");
  const email = String(formData.get("email") ?? "");
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  if (!email || !origin) redirect(`/${locale}/connexion?erreur=indisponible`);
  let result: Awaited<ReturnType<typeof requestPasswordReset>>;
  try {
    result = await requestPasswordReset(
      { email, redirectTo: `${origin}/auth/confirm?type=recovery&next=/${locale}` },
      resetRule(),
    );
  } catch {
    redirect(`/${locale}/connexion?erreur=indisponible`);
  }
  redirect(`/${locale}/connexion?${result.ok ? "envoye=1" : "erreur=debit"}`);
};
