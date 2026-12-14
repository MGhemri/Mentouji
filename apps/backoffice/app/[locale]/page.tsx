import { notFound } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { GROUPS, SECTION_LABEL } from "../../lib/sections";

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <main>
      <h1 className="mj-title">{t(locale, "bo.home.title")}</h1>
      <p>{t(locale, "bo.home.intro")}</p>
      {GROUPS.map((g) => (
        <section key={g.key}>
          <h2 className="bo-h2">{t(locale, g.key)}</h2>
          <ul className="bo-grid">
            {g.items.map((id) => (
              <li key={id}>
                <a href={`/${locale}/${id}`}>{t(locale, SECTION_LABEL(id))}</a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
