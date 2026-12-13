import { notFound, redirect } from "next/navigation";
import { isLocale, t, otherLocale } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { apply } from "./actions";

export const dynamic = "force-dynamic";

export default async function Candidature({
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
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { erreur } = await searchParams;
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
        <LocaleSwitch locale={locale} href={`/${otherLocale(locale)}/candidature`} />
      </header>
      <h1 className="mj-title">{t(locale, "application.title")}</h1>
      {erreur ? <p role="alert">{t(locale, "application.error")}</p> : null}
      <form action={apply} style={{ display: "grid", gap: "var(--space-3)" }}>
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t(locale, "application.type.label")}
          <select name="type" required style={{ display: "block", inlineSize: "100%" }}>
            <option value="SELLER">{t(locale, "application.type.SELLER")}</option>
            <option value="BUSINESS">{t(locale, "application.type.BUSINESS")}</option>
          </select>
        </label>
        <label>
          {t(locale, "application.name")}
          <input
            name="name"
            required
            minLength={2}
            maxLength={120}
            style={{ display: "block", inlineSize: "100%" }}
          />
        </label>
        <button className="mj-btn mj-btn--primary" type="submit">
          {t(locale, "application.submit")}
        </button>
      </form>
    </main>
  );
}
