"use client";
import { usePathname } from "next/navigation";
import { t, otherLocale, type Locale, type MessageKey } from "@mentouji/i18n";
import { BrandLogo } from "@mentouji/ui";

const LINKS: readonly { path: string; key: MessageKey }[] = [
  { path: "catalogue", key: "nav.public.explore" },
  { path: "catalogue-pro", key: "home.pro" },
  { path: "appels-offres", key: "home.quotes" },
  { path: "panier", key: "nav.public.cart" },
  { path: "commandes", key: "nav.public.orders" },
  { path: "vendeur/produits", key: "home.seller" },
  { path: "aide", key: "home.help" },
];

/**
 * En-tête commun : logo, menu, langue, connexion et inscription. Les liens n'accordent aucun droit :
 * chaque page reste protégée côté serveur (une page réservée renvoie vers la connexion).
 */
export function SiteHeader({ locale }: { locale: Locale }) {
  const pathname = usePathname() ?? `/${locale}`;
  const other = otherLocale(locale);
  const switchHref = pathname.replace(new RegExp(`^/${locale}(?=/|$)`), `/${other}`);
  const isActive = (path: string) => pathname.startsWith(`/${locale}/${path}`);
  return (
    <header className="w-header">
      <div className="w-header__bar">
        <a className="w-header__logo" href={`/${locale}`}>
          <BrandLogo logo="public" locale={locale} width={140} />
        </a>
        <div className="w-header__actions">
          <a className="mj-link" href={`/${locale}/compte`}>
            {t(locale, "account.title")}
          </a>
          <a className="mj-link" href={`/${locale}/connexion`}>
            {t(locale, "auth.login.title")}
          </a>
          <a className="mj-btn mj-btn--primary" href={`/${locale}/inscription`}>
            {t(locale, "auth.signup.link")}
          </a>
          <a className="mj-link" href={switchHref} hrefLang={other} lang={other}>
            {t(locale, "locale.switch")}
          </a>
        </div>
        <nav className="w-nav" aria-label={t(locale, "nav.public.home")}>
          <a href={`/${locale}`} aria-current={pathname === `/${locale}` ? "page" : undefined}>
            {t(locale, "nav.public.home")}
          </a>
          {LINKS.map((l) => (
            <a
              key={l.path}
              href={`/${locale}/${l.path}`}
              aria-current={isActive(l.path) ? "page" : undefined}
            >
              {t(locale, l.key)}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}
