"use server";
import { redirect } from "next/navigation";
import { isLocale } from "@mentouji/i18n";
import { signUpWithPassword } from "@mentouji/auth-ssr/next";

const TYPES = ["BUYER", "BUSINESS", "SELLER"] as const;
const num = (v: string | undefined, d: number) =>
  v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d;
// Limites de sécurité (anti-abus), paramétrables par l'environnement ; aucune règle commerciale.
const rule = () => {
  const windowMs = num(process.env.AUTH_SIGNUP_WINDOW_SECONDS, 3600) * 1000;
  return {
    perAccount: { limit: num(process.env.AUTH_SIGNUP_ACCOUNT_LIMIT, 3), windowMs },
    perIp: { limit: num(process.env.AUTH_SIGNUP_IP_LIMIT, 10), windowMs },
  };
};

/** Inscription : toujours un compte acheteur ; le type choisi n'oriente que la suite (candidature après confirmation de l'adresse). */
export const signUp = async (formData: FormData) => {
  const locale = String(formData.get("locale"));
  if (!isLocale(locale)) redirect("/fr/inscription");
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const displayName = String(formData.get("name") ?? "").trim();
  const rawType = String(formData.get("type") ?? "BUYER");
  const type = (TYPES as readonly string[]).includes(rawType) ? rawType : "BUYER";
  if (!email || password.length < 10 || displayName.length < 2)
    redirect(`/${locale}/inscription?erreur=invalide&type=${type}`);
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  if (!origin) redirect(`/${locale}/inscription?erreur=indisponible&type=${type}`);
  const next = type === "BUYER" ? `/${locale}` : `/${locale}/candidature`;
  let result: Awaited<ReturnType<typeof signUpWithPassword>>;
  try {
    result = await signUpWithPassword(
      {
        email,
        password,
        displayName: displayName.slice(0, 120),
        redirectTo: `${origin}/auth/confirm?type=signup&next=${encodeURIComponent(next)}`,
      },
      rule(),
    );
  } catch {
    redirect(`/${locale}/inscription?erreur=indisponible&type=${type}`);
  }
  if (!result.ok) {
    const code =
      result.reason === "rate_limited" ? "debit" : result.reason === "weak" ? "faible" : "invalide";
    redirect(`/${locale}/inscription?erreur=${code}&type=${type}`);
  }
  redirect(`/${locale}/inscription?envoye=1&type=${type}`);
};
