import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { NavItem, ViewState } from "@mentouji/domain";
import { type LogoKey, logoAssetPath, logoSize } from "@mentouji/brand";
import { type Locale, type MessageKey, direction, t } from "@mentouji/i18n";

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "destructive";

export const Button = ({
  variant = "primary",
  loading = false,
  disabled,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; loading?: boolean }) => (
  <button
    type="button"
    {...rest}
    className={`mj-btn mj-btn--${variant}`}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
  >
    {children}
  </button>
);

const STATE_ICON: Record<ViewState, string> = {
  loading: "⏳",
  empty: "∅",
  error: "⚠",
  offline: "⛔",
  forbidden: "🔒",
  ready: "✓",
};

/**
 * État d'écran obligatoire (loading/empty/error/offline/forbidden/ready).
 * L'état est porté par un texte + une icône, jamais par la couleur seule.
 * `forbidden` ne révèle pas l'existence de la ressource.
 */
export const StateView = ({
  state,
  locale,
  onRetry,
  children,
}: {
  state: ViewState;
  locale: Locale;
  onRetry?: () => void;
  children?: ReactNode;
}) => {
  const title = t(locale, `state.${state}.title` as MessageKey);
  const body = t(locale, `state.${state}.body` as MessageKey);
  const live = state === "error" || state === "forbidden" ? "alert" : "status";
  return (
    <section
      className={`mj-state mj-state--${state}`}
      role={live}
      aria-busy={state === "loading" || undefined}
      dir={direction(locale)}
    >
      <span className="mj-state__icon" aria-hidden="true">
        {STATE_ICON[state]}
      </span>
      <h2 className="mj-state__title">{title}</h2>
      <p className="mj-state__body">{body}</p>
      {state === "loading" && (
        <div aria-hidden="true" style={{ inlineSize: "100%" }}>
          <span className="mj-skeleton" />
          <br />
          <span className="mj-skeleton" style={{ inlineSize: "60%" }} />
        </div>
      )}
      {(state === "error" || state === "offline") && onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {t(locale, "action.retry")}
        </Button>
      )}
      {children}
    </section>
  );
};

/** Navigation squelette. Indication d'interface : le serveur reste la barrière d'autorisation. */
export const NavBar = ({
  items,
  locale,
  activeId,
  hrefFor,
  label,
  experience,
}: {
  items: readonly NavItem[];
  locale: Locale;
  activeId?: string;
  hrefFor: (id: string) => string;
  label: string;
  experience?: "public" | "pro" | "business" | "backoffice";
}) => (
  <nav className="mj-nav" aria-label={label} dir={direction(locale)} data-experience={experience}>
    <ul>
      {items.map((item) => (
        <li key={item.id}>
          <a href={hrefFor(item.id)} aria-current={item.id === activeId ? "page" : undefined}>
            {t(locale, item.labelKey as MessageKey)}
          </a>
        </li>
      ))}
    </ul>
  </nav>
);

/** Logo officiel, jamais déformé ni retourné en RTL. */
export const BrandLogo = ({
  logo,
  locale,
  base = "/brand",
  width,
}: {
  logo: LogoKey;
  locale: Locale;
  base?: string;
  width?: number;
}) => {
  const size = logoSize(logo);
  const w = width ?? Math.min(size.width, 240);
  return (
    <img
      className="mj-logo"
      src={logoAssetPath(logo, base)}
      alt={t(locale, "brand.logo.alt")}
      width={w}
      height={Math.round((w * size.height) / size.width)}
    />
  );
};

/** Bascule FR/AR : lien simple (fonctionne sans JavaScript), langue cible libellée dans sa propre langue. */
export const LocaleSwitch = ({ locale, href }: { locale: Locale; href: string }) => (
  <a
    className="mj-link"
    href={href}
    hrefLang={locale === "fr" ? "ar" : "fr"}
    lang={locale === "fr" ? "ar" : "fr"}
  >
    {t(locale, "locale.switch")}
  </a>
);

/** Bandeau obligatoire sur les pages de démonstration : ces espaces ne sont PAS authentifiés. */
export const DemoBanner = ({ locale }: { locale: Locale }) => (
  <p className="mj-demo" role="note" dir={direction(locale)}>
    {t(locale, "demo.banner")}
  </p>
);
