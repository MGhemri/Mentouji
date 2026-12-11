import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { MfaEnroll } from "./enroll";
import { verifyTotp } from "./actions";

// Seconde étape obligatoire des rôles internes : sans aal2, les écrans protégés renvoient ici.
export const dynamic = "force-dynamic";

export default async function Mfa({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const auth = await resolveSession(client);
  if (!guard(auth, { requireMfa: false }).allow) redirect(`/${locale}/connexion`);
  if (auth.status === "authenticated" && auth.aal === "aal2") redirect(`/${locale}`);
  const { erreur } = await searchParams;
  const { data } = await client.auth.mfa.listFactors();
  const verified = (data?.totp ?? []).find((f) => f.status === "verified");
  return (
    <main style={{ maxInlineSize: "28rem" }}>
      <h1 className="mj-title">{t(locale, "mfa.title")}</h1>
      <p>{t(locale, verified ? "mfa.challenge.help" : "mfa.enroll.help")}</p>
      {erreur && <p role="alert">{t(locale, "mfa.error")}</p>}
      {verified ? (
        <form action={verifyTotp} style={{ display: "grid", gap: "var(--space-3)" }}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="factor" value={verified.id} />
          <label>
            {t(locale, "mfa.code")}
            <input name="code" inputMode="numeric" autoComplete="one-time-code" required />
          </label>
          <button type="submit">{t(locale, "mfa.confirm")}</button>
        </form>
      ) : (
        <MfaEnroll
          locale={locale}
          labels={{
            start: t(locale, "mfa.enroll.start"),
            secret: t(locale, "mfa.enroll.secret"),
            code: t(locale, "mfa.code"),
            confirm: t(locale, "mfa.confirm"),
            error: t(locale, "mfa.error"),
          }}
        />
      )}
    </main>
  );
}
