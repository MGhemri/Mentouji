import { t, type Locale, type MessageKey } from "@mentouji/i18n";

const LINKS: readonly { path: string; key: MessageKey }[] = [
  { path: "catalogue", key: "nav.public.explore" },
  { path: "catalogue-pro", key: "home.pro" },
  { path: "appels-offres", key: "home.quotes" },
  { path: "panier", key: "nav.public.cart" },
  { path: "commandes", key: "nav.public.orders" },
  { path: "vendeur/produits", key: "home.seller" },
  { path: "compte", key: "account.title" },
  { path: "aide", key: "home.help" },
];

/**
 * Navigation commune du site : simples liens, sans droit implicite. Chaque page reste protégée côté serveur
 * (une page réservée renvoie vers la connexion), ce menu n'est qu'une aide pour parcourir la plateforme.
 */
export function SiteNav({ locale }: { locale: Locale }) {
  return (
    <nav
      aria-label={t(locale, "nav.public.home")}
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "var(--space-4)",
        marginBlockEnd: "var(--space-4)",
        alignItems: "center",
      }}
    >
      <a className="mj-link" href={`/${locale}`}>
        {t(locale, "nav.public.home")}
      </a>
      {LINKS.map((l) => (
        <a key={l.path} className="mj-link" href={`/${locale}/${l.path}`}>
          {t(locale, l.key)}
        </a>
      ))}
      <a className="mj-link" href={`/${locale}/connexion`}>
        {t(locale, "auth.login.title")}
      </a>
      <a className="mj-link mj-btn mj-btn--primary" href={`/${locale}/inscription`}>
        {t(locale, "auth.signup.link")}
      </a>
    </nav>
  );
}
