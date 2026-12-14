import { t, type Locale } from "@mentouji/i18n";
import type { ProductCard } from "../lib/catalog";

export function ProductGrid({ locale, cards }: { locale: Locale; cards: ProductCard[] }) {
  return (
    <ul className="w-grid">
      {cards.map((p) => (
        <li key={p.id} className="w-card">
          <a href={`/${locale}/catalogue/${p.id}`}>
            <div className="w-thumb" aria-hidden="true">
              {p.photo ? <img src={p.photo} alt="" loading="lazy" /> : p.name.slice(0, 1)}
            </div>
            <div className="w-card__body">
              <span className="w-card__title">{p.name}</span>
              {p.origin ? <span className="w-card__meta">{p.origin}</span> : null}
              {p.priceFrom ? (
                <span className="w-card__price">
                  {t(locale, "catalog.from")} {p.priceFrom}
                </span>
              ) : null}
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}
