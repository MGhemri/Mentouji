"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { requestPasswordReset, signInWithPassword } from "@mentouji/auth-ssr/next";

// Limites de sécurité (anti force brute) : paramétrables par l'environnement, jamais des règles commerciales.
const num = (v: string | undefined, d: number) =>
  v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d;
const rules = (prefix: "LOGIN" | "RESET", d: { acct: number; ip: number; win: number }) => ({
  perAccount: {
    limit: num(process.env[`AUTH_${prefix}_ACCOUNT_LIMIT`], d.acct),
    windowMs: num(process.env[`AUTH_${prefix}_WINDOW_SECONDS`], d.win) * 1000,
  },
  perIp: {
    limit: num(process.env[`AUTH_${prefix}_IP_LIMIT`], d.ip),
    windowMs: num(process.env[`AUTH_${prefix}_WINDOW_SECONDS`], d.win) * 1000,
  },
});
const loginRule = () => rules("LOGIN", { acct: 5, ip: 30, win: 300 });
const resetRule = () => rules("RESET", { acct: 3, ip: 10, win: 3600 });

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
