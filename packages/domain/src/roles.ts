/** Les six rôles validés (D-V3) + LOGISTICS_OPERATOR (partenaire logistique, D-A1, fondations E2). Identiques à l'enum SQL `app_role` (vérifié par test). */
export const ROLES = [
  "BUYER",
  "BUSINESS_BUYER",
  "SELLER",
  "COMMERCIAL",
  "MANAGER",
  "ADMIN",
  "LOGISTICS_OPERATOR",
  "COMPTABLE",
  "JURISTE",
  "SUPPORT",
  "MODERATEUR",
] as const;
export type Role = (typeof ROLES)[number];

/** Rôles internes : jamais attribuables via l'inscription publique (IAM-02). */
export const INTERNAL_ROLES = [
  "COMMERCIAL",
  "MANAGER",
  "ADMIN",
  "COMPTABLE",
  "JURISTE",
  "SUPPORT",
  "MODERATEUR",
] as const satisfies readonly Role[];

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && (ROLES as readonly string[]).includes(value);

export const isInternalRole = (role: Role): boolean =>
  (INTERNAL_ROLES as readonly Role[]).includes(role);

export const SCOPE_TYPES = ["global", "organization", "store", "territory"] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

/**
 * Clés de permission (identifiants uniquement). La matrice rôle -> permission
 * vit en base (tables `permissions` / `role_permissions`) : les clients ne
 * dupliquent jamais les droits, ils peuvent seulement masquer des menus.
 */
export const PERMISSIONS = [
  "org.read",
  "org.members.manage",
  "store.read",
  "store.manage",
  "store.moderate",
  "dossier.prepare",
  "dossier.validate",
  "dossier.assign",
  "role.assign",
  "role.assign.privileged",
  "audit.read",
  "config.read",
  "config.manage",
  "config.publish",
  "finance.config.prepare",
  "finance.config.approve",
  "accounting.read",
  "accounting.journal",
  "accounting.export",
  "billing.record_payment",
  "legal.read",
  "legal.decide",
  "legal.documents.manage",
  "support.read",
  "catalog.moderate",
  "logistics.read",
  "logistics.operate",
  "logistics.configure",
  "quote.request",
  "quote.respond",
  "payment.verify",
  "billing.manage",
  "crm.manage",
  "crm.all",
  "b2b.terms.set",
  "b2b.terms.floor",
] as const;
export type Permission = (typeof PERMISSIONS)[number];
