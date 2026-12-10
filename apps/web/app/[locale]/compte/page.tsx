import { notFound, redirect } from "next/navigation";
import { isLocale, t, otherLocale } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Page protégée : l'identité est vérifiée auprès du serveur d'authentification à chaque requête (jamais déduite du cookie seul).
export const dynamic = "force-dynamic";

export default async function Compte({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const outcome = guard(await resolveSession(client), { requireMfa: false });
  if (!outcome.allow)
    redirect(
      `/${locale}/connexion${outcome.reason === "unavailable" ? "?erreur=indisponible" : ""}`,
    );
  // Les droits restent évalués en base (RLS) : on lit seulement les attributions de l'utilisateur lui-même.
  const { data: roles } = await client
    .from("role_assignments")
    .select("role")
    .eq("user_id", outcome.user.id)
    .is("revoked_at", null);
  return (
    <main style={{ maxInlineSize: "32rem" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-4)",
        }}
      >
        <BrandLogo logo="public" locale={locale} width={160} />
        <LocaleSwitch locale={locale} href={`/${otherLocale(locale)}/compte`} />
      </header>
      <h1 className="mj-title">{t(locale, "account.title")}</h1>
      <dl>
        <dt>{t(locale, "auth.field.email")}</dt>
        <dd data-testid="account-email">{outcome.user.email}</dd>
        <dt>{t(locale, "account.roles")}</dt>
        <dd data-testid="account-roles">
          {(roles ?? []).map((r) => t(locale, `role.${r.role}` as never)).join(", ") || "—"}
        </dd>
      </dl>
      <form action="/auth/signout" method="post">
        <button className="mj-btn mj-btn--primary" type="submit">
          {t(locale, "auth.logout")}
        </button>
      </form>
    </main>
  );
}
