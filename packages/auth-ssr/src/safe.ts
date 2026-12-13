/** Redirection post-authentification : uniquement un chemin relatif du même site (anti open-redirect). */
export const safeRedirectPath = (
  candidate: string | null | undefined,
  fallback: string,
): string => {
  if (!candidate) return fallback;
  if (!candidate.startsWith("/") || candidate.startsWith("//") || candidate.startsWith("/\\"))
    return fallback;
  if ([...candidate].some((ch) => ch.charCodeAt(0) < 32 || ch === "\\")) return fallback;
  try {
    const u = new URL(candidate, "http://local.invalid");
    if (u.origin !== "http://local.invalid") return fallback;
    return u.pathname + u.search;
  } catch {
    return fallback;
  }
};

/** Protection CSRF des actions d'état (déconnexion) : l'origine de la requête doit être celle du site. */
export const isSameOrigin = (
  headers: { get(name: string): string | null },
  siteOrigin: string,
): boolean => {
  const origin = headers.get("origin");
  if (origin) return origin === siteOrigin;
  const site = headers.get("sec-fetch-site");
  return site === "same-origin";
};

export const EMAIL_OTP_TYPES = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
] as const;
export type EmailOtpType = (typeof EMAIL_OTP_TYPES)[number];
export const parseOtpType = (v: string | null): EmailOtpType | null =>
  (EMAIL_OTP_TYPES as readonly string[]).includes(v ?? "") ? (v as EmailOtpType) : null;

/** Première adresse de X-Forwarded-For (derrière le proxy de la plateforme), sinon `unknown`. */
export const clientIp = (headers: { get(name: string): string | null }): string =>
  headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
