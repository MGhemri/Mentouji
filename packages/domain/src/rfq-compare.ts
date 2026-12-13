/** Comparatif des offres d'un appel d'offres : tri par prix puis délai, repères « moins cher » et « plus rapide ». Aucune pondération inventée. */
export type RfqOffer = {
  id: string;
  storeId: string;
  unitPriceCents: number;
  leadTimeDays: number;
};
export type ComparedOffer = RfqOffer & {
  /** Prix unitaire × quantité demandée, en centimes, sous forme de chaîne (évite toute perte de précision). */
  totalCents: string;
  cheapest: boolean;
  fastest: boolean;
  /** Écart de prix unitaire avec la moins chère, en centimes (0 pour la moins chère). */
  extraCents: number;
};

export const compareOffers = (offers: RfqOffer[], quantity: number): ComparedOffer[] => {
  if (offers.length === 0) return [];
  const minPrice = Math.min(...offers.map((o) => o.unitPriceCents));
  const minLead = Math.min(...offers.map((o) => o.leadTimeDays));
  return [...offers]
    .sort(
      (a, b) =>
        a.unitPriceCents - b.unitPriceCents ||
        a.leadTimeDays - b.leadTimeDays ||
        a.id.localeCompare(b.id),
    )
    .map((o) => ({
      ...o,
      totalCents: (BigInt(o.unitPriceCents) * BigInt(Math.max(0, Math.trunc(quantity)))).toString(),
      cheapest: o.unitPriceCents === minPrice,
      fastest: o.leadTimeDays === minLead,
      extraCents: o.unitPriceCents - minPrice,
    }));
};
