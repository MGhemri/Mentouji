import { notFound } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import {
  loadCategories,
  loadProductCards,
  type Category,
  type ProductCard,
} from "../../lib/catalog";
import { ProductGrid } from "../../components/product-grid";

// Données lues à la demande (catalogue vivant) ; sans configuration, la page d'accueil reste affichable sans produits.
export const dynamic = "force-dynamic";

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  let categories: Category[] = [];
  let cards: ProductCard[] = [];
  if (readPublicEnv()) {
    try {
      const client = await serverSupabaseFromRequest();
      categories = await loadCategories(client, locale);
      cards = (await loadProductCards(client, locale, { limit: 8 })).cards;
    } catch {
      // Accueil sans catalogue plutôt qu'une erreur : le catalogue a son propre état d'indisponibilité.
    }
  }
  return (
    <main>
      <section className="w-hero">
        <h1>{t(locale, "app.name")}</h1>
        <p>{t(locale, "app.tagline")}</p>
        <p>{t(locale, "home.welcome")}</p>
        <div className="w-hero__cta">
          <a className="mj-btn w-cta" href={`/${locale}/catalogue`}>
            {t(locale, "home.discover")}
          </a>
          <a className="mj-btn w-cta w-cta--ghost" href={`/${locale}/inscription`}>
            {t(locale, "auth.signup.link")}
          </a>
        </div>
      </section>
      {categories.length > 0 ? (
        <>
          <h2 className="w-section-title">{t(locale, "home.categories")}</h2>
          <ul className="w-pills">
            {categories.map((c) => (
              <li key={c.slug}>
                <a href={`/${locale}/catalogue?c=${c.slug}`}>{c.name}</a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {cards.length > 0 ? (
        <>
          <h2 className="w-section-title">{t(locale, "home.selection")}</h2>
          <ProductGrid locale={locale} cards={cards} />
        </>
      ) : null}
    </main>
  );
}
