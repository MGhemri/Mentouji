import { notFound } from "next/navigation";
import { isLocale, otherLocale, t } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <main>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-4)",
          flexWrap: "wrap",
        }}
      >
        <BrandLogo logo="public" locale={locale} width={200} />
        <LocaleSwitch locale={locale} href={`/${otherLocale(locale)}`} />
      </header>
      <h1 className="mj-title">{t(locale, "app.name")}</h1>
      <p>{t(locale, "app.tagline")}</p>
      <p>{t(locale, "home.welcome")}</p>
      <p>
        <a className="mj-btn mj-btn--primary" href={`/${locale}/catalogue`}>
          {t(locale, "nav.public.explore")}
        </a>{" "}
        <a className="mj-btn" href={`/${locale}/inscription`}>
          {t(locale, "auth.signup.link")}
        </a>
      </p>
    </main>
  );
}
