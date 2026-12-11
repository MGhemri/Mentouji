import type { Role } from "./roles";

/** Expériences d'après design/screens.json. Business = espace du compte acheteur pro. */
export type Experience = "public" | "pro" | "business" | "backoffice";

export type NavItem = { id: string; labelKey: string };

/** Entrées de navigation squelette (design/screens.json > navigation). Indication UI : le serveur reste la barrière. */
export const NAVIGATION: Record<Experience, readonly NavItem[]> = {
  public: [
    { id: "home", labelKey: "nav.public.home" },
    { id: "explore", labelKey: "nav.public.explore" },
    { id: "cart", labelKey: "nav.public.cart" },
    { id: "orders", labelKey: "nav.public.orders" },
    { id: "profile", labelKey: "nav.public.profile" },
  ],
  pro: [
    { id: "home", labelKey: "nav.pro.home" },
    { id: "orders", labelKey: "nav.pro.orders" },
    { id: "products", labelKey: "nav.pro.products" },
    { id: "finance", labelKey: "nav.pro.finance" },
    { id: "profile", labelKey: "nav.pro.profile" },
  ],
  business: [
    { id: "home", labelKey: "nav.business.home" },
    { id: "explore", labelKey: "nav.business.explore" },
    { id: "quotes", labelKey: "nav.business.quotes" },
    { id: "orders", labelKey: "nav.business.orders" },
    { id: "account", labelKey: "nav.business.account" },
  ],
  backoffice: [
    { id: "dashboard", labelKey: "nav.backoffice.dashboard" },
    { id: "crm", labelKey: "nav.backoffice.crm" },
    { id: "operations", labelKey: "nav.backoffice.operations" },
    { id: "support", labelKey: "nav.backoffice.support" },
    { id: "configuration", labelKey: "nav.backoffice.configuration" },
  ],
};

/** Expériences proposées par rôle. Pas d'accès implicite : un rôle absent => liste vide (default deny). */
export const EXPERIENCES_BY_ROLE: Record<Role, readonly Experience[]> = {
  BUYER: ["public"],
  BUSINESS_BUYER: ["public", "business"],
  SELLER: ["pro"],
  COMMERCIAL: ["backoffice"],
  MANAGER: ["backoffice"],
  ADMIN: ["backoffice"],
  COMPTABLE: ["backoffice"],
  JURISTE: ["backoffice"],
  SUPPORT: ["backoffice"],
  MODERATEUR: ["backoffice"],
  // Partenaire logistique : expérience du back-office restreinte à son organisation (D-A2) ; le serveur reste la barrière.
  LOGISTICS_OPERATOR: ["backoffice"],
};

export const experiencesForRoles = (roles: readonly Role[]): Experience[] => {
  const set = new Set<Experience>();
  for (const role of roles) for (const e of EXPERIENCES_BY_ROLE[role] ?? []) set.add(e);
  return [...set];
};

export const navigationFor = (experience: Experience): readonly NavItem[] => NAVIGATION[experience];
