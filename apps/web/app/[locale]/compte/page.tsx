import { notFound, redirect } from "next/navigation";
import { isLocale, t, otherLocale } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { submitDossier } from "../candidature/actions";
import { eraseAccount } from "./actions";

// Page protégée : l'identité est vérifiée auprès du serveur d'authentification à chaque requête (jamais déduite du cookie seul).
export const dynamic = "force-dynamic";

export default async function Compte({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { locale } = await params;
  const { erreur } = await searchParams;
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
  const { data: orgs } = await client
    .from("organizations")
    .select("id,name,type,status")
    .order("created_at", { ascending: false });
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
      <h2>{t(locale, "application.list")}</h2>
      {(orgs ?? []).length === 0 ? <p>{t(locale, "application.none")}</p> : null}
      <ul>
        {(orgs ?? []).map((o) => (
          <li key={o.id as string}>
            {String(o.name)} — {t(locale, `application.type.${o.type}` as never)} —{" "}
            {t(locale, `dossier.status.${o.status}` as never)}
            {o.status === "draft" ? (
              <form
                action={submitDossier}
                style={{ display: "inline", marginInlineStart: "var(--space-3)" }}
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="org" value={String(o.id)} />
                <button className="mj-btn" type="submit">
                  {t(locale, "application.send")}
                </button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
      <p>
        <a href={`/${locale}/candidature`}>{t(locale, "application.title")}</a>
      </p>
      <h2>{t(locale, "privacy.title")}</h2>
      <p>
        <a href="/api/v1/me/export" download="mentouji-mes-donnees.json">
          {t(locale, "privacy.export")}
        </a>
      </p>
      {erreur === "effacement" && <p role="alert">{t(locale, "privacy.eraseError")}</p>}
      <form action={eraseAccount}>
        <input type="hidden" name="locale" value={locale} />
        <label>
          <input type="checkbox" name="confirm" /> {t(locale, "privacy.eraseConfirm")}
        </label>
        <button className="mj-btn" type="submit">
          {t(locale, "privacy.erase")}
        </button>
      </form>
      <form action="/auth/signout" method="post">
        <button className="mj-btn mj-btn--primary" type="submit">
          {t(locale, "auth.logout")}
        </button>
      </form>
    </main>
  );
}
