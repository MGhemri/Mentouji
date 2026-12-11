/** Réglages commerciaux éditables par l'administrateur et le manager. Aucune valeur par défaut ici : tout vient des règles versionnées. */
export type FieldKind = "percent" | "int" | "cents";
export type Field = { name: string; kind: FieldKind; nullable: boolean; max?: number };
export type Group = { key: string; fields: readonly Field[] };

export const GROUPS: readonly Group[] = [
  {
    key: "billing.seller",
    fields: [
      { name: "commission_percent", kind: "percent", nullable: false },
      { name: "b2b_commission_percent", kind: "percent", nullable: true },
      { name: "monthly_fee_cents", kind: "cents", nullable: false },
      { name: "due_days", kind: "int", nullable: false, max: 120 },
      { name: "suspend_after_days", kind: "int", nullable: false, max: 120 },
    ],
  },
  {
    key: "billing.business",
    fields: [
      { name: "service_fee_percent", kind: "percent", nullable: true },
      { name: "free_purchases", kind: "int", nullable: false, max: 1000 },
      { name: "due_days", kind: "int", nullable: false, max: 120 },
    ],
  },
  {
    key: "billing.featured",
    fields: [{ name: "price_cents_per_month", kind: "cents", nullable: true }],
  },
  {
    key: "orders.payment",
    fields: [
      { name: "max_cod_refusals", kind: "int", nullable: false, max: 50 },
      { name: "proof_hours", kind: "int", nullable: false, max: 720 },
      { name: "proof_hours_perishable", kind: "int", nullable: false, max: 720 },
    ],
  },
] as const;

/** Convertit la saisie ; `undefined` si invalide, `null` pour « à fixer » (champ nullable laissé vide). */
export const parseField = (f: Field, raw: string): number | null | undefined => {
  const v = raw.trim().replace(",", ".");
  if (v === "") return f.nullable ? null : undefined;
  if (!/^\d+(\.\d{1,4})?$/.test(v)) return undefined;
  const n = Number(v);
  if (f.kind === "percent") return n <= 100 ? n : undefined;
  if (!Number.isInteger(n)) return undefined;
  return n <= (f.max ?? 1_000_000_000) ? n : undefined;
};
