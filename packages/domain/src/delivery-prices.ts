import { parseFeeInput } from "./money";

export type DeliveryPriceRow = {
  wilaya: string;
  audience: "public" | "business";
  fee_cents: number | null;
};

/** Lit les champs `fee_<code>_<public|business>` d'un formulaire (montants en dinars) et prépare la liste à enregistrer. `invalid` = nombre de saisies illisibles. */
export const deliveryPriceRows = (
  get: (name: string) => string,
  codes: readonly string[],
): { rows: DeliveryPriceRow[]; invalid: number } => {
  const rows: DeliveryPriceRow[] = [];
  let invalid = 0;
  for (const wilaya of codes)
    for (const audience of ["public", "business"] as const) {
      const v = parseFeeInput(get(`fee_${wilaya}_${audience}`));
      if (v === "invalid") invalid += 1;
      else rows.push({ wilaya, audience, fee_cents: v === null ? null : Number(v) });
    }
  return { rows, invalid };
};
