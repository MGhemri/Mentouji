import { notFound } from "next/navigation";
import { VIEW_STATES, navigationFor, type Role } from "@mentouji/domain";
import { isLocale, otherLocale, t } from "@mentouji/i18n";
import { BrandLogo, DemoBanner, LocaleSwitch, NavBar } from "@mentouji/ui";

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const roles = "COMMERCIAL,MANAGER,ADMIN".split(",") as Role[];
  return (
    <main>
      <DemoBanner locale={locale} />
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-4)",
          flexWrap: "wrap",
        }}
      >
        <BrandLogo logo="main" locale={locale} width={200} />
        <LocaleSwitch locale={locale} href={`/${otherLocale(locale)}`} />
      </header>
      <NavBar
        items={navigationFor("backoffice")}
        locale={locale}
        label="Navigation"
        hrefFor={() => `/${locale}`}
        activeId={navigationFor("backoffice")[0]?.id}
      />
      <h1 className="mj-title">{t(locale, "skeleton.page.title")}</h1>
      <p>{t(locale, "skeleton.page.body")}</p>
      <h2 className="mj-title">{t(locale, "app.name")}</h2>
      <ul>
        {roles.map((r) => (
          <li key={r}>
            <a className="mj-link" href={`/${locale}/espace/${r}`}>
              {t(locale, `role.${r}`)}
            </a>
          </li>
        ))}
      </ul>
      <ul>
        {[
          "dossiers",
          "expeditions",
          "preuves",
          "facturation",
          "comptabilite",
          "moderation",
          "producteurs",
          "familles",
          "avis",
          "livraison",
          "incidents",
          "tickets",
          "crm",
          "tarifs-b2b",
          "support",
          "juridique",
          "reglages",
          "regles-retours",
          "editeur",
          "mfa",
        ].map((r) => (
          <li key={r}>
            <a className="mj-link" href={`/${locale}/${r}`}>
              {t(locale, `backoffice.nav.${r}` as never)}
            </a>
          </li>
        ))}
      </ul>
      <ul>
        {VIEW_STATES.map((s) => (
          <li key={s}>
            <a className="mj-link" href={`/${locale}/etats/${s}`}>
              {s}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
