import { notFound } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import {
  loadCategories,
  loadProductCards,
  type Category,
  type ProductCard,
} from "../../../lib/catalog";
import { ProductGrid } from "../../../components/product-grid";

// Catalogue public : seuls les produits actifs de boutiques actives d'organisations validées sont lisibles (RLS) ;
// l'audience B2C/B2B des SKU est filtrée par la base selon le compte (aucun filtrage côté client n'est une protection).
export const dynamic = "force-dynamic";

export default async function Catalogue({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; c?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { q, c } = await searchParams;
  let cards: ProductCard[] = [];
  let categories: Category[] = [];
  let unavailable = false;
  if (!readPublicEnv()) unavailable = true;
  else {
    const client = await serverSupabaseFromRequest();
    categories = await loadCategories(client, locale);
    const categoryId = categories.find((x) => x.slug === c)?.id;
    const res = await loadProductCards(client, locale, { term: q, categoryId, limit: 60 });
    cards = res.cards;
    unavailable = res.error;
  }
  return (
    <main>
      <h1 className="mj-title">{t(locale, "catalog.title")}</h1>
      <form method="get" role="search" className="w-search">
        {c ? <input type="hidden" name="c" value={c} /> : null}
        <label>
          {t(locale, "catalog.search")}
          <input name="q" defaultValue={q ?? ""} maxLength={60} />
        </label>
        <button className="mj-btn mj-btn--primary" type="submit">
          {t(locale, "catalog.search.submit")}
        </button>
      </form>
      {categories.length > 0 ? (
        <ul className="w-pills" aria-label={t(locale, "home.categories")}>
          <li>
            <a href={`/${locale}/catalogue`} aria-current={!c ? "true" : undefined}>
              {t(locale, "catalog.all")}
            </a>
          </li>
          {categories.map((x) => (
            <li key={x.slug}>
              <a
                href={`/${locale}/catalogue?c=${x.slug}`}
                aria-current={c === x.slug ? "true" : undefined}
              >
                {x.name}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {unavailable ? <p role="status">{t(locale, "catalog.unavailable")}</p> : null}
      {!unavailable && cards.length === 0 ? (
        <p role="status">{t(locale, "catalog.empty")}</p>
      ) : null}
      <ProductGrid locale={locale} cards={cards} />
    </main>
  );
}
