import type { MessageKey } from "@mentouji/i18n";

/** Rubriques du back-office, regroupées. Simple aide à la navigation : chaque page décide elle-même des droits (côté serveur). */
export const GROUPS: readonly { key: MessageKey; items: readonly string[] }[] = [
  {
    key: "bo.group.operations",
    items: ["dossiers", "expeditions", "preuves", "livraison", "incidents", "regles-retours"],
  },
  { key: "bo.group.catalog", items: ["moderation", "producteurs", "familles", "avis"] },
  { key: "bo.group.finance", items: ["facturation", "comptabilite", "tarifs-b2b"] },
  { key: "bo.group.customers", items: ["tickets", "support", "crm"] },
  { key: "bo.group.settings", items: ["reglages", "editeur", "juridique"] },
  { key: "bo.group.security", items: ["mfa"] },
];
export const SECTION_LABEL = (id: string): MessageKey => `backoffice.nav.${id}` as MessageKey;
