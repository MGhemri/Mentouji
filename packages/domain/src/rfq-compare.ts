/** Comparatif des offres d'un appel d'offres : tri par prix puis délai, repères « moins cher » et « plus rapide ». Aucune pondération inventée. Les montants sont calculés en entiers exacts (bigint) : aucune conversion en nombre flottant. */
export type RfqOffer = {
  id: string;
  storeId: string;
  /** Prix unitaire en centimes : entier exact (chaîne de chiffres, bigint ou entier sûr). */
  unitPriceCents: string | bigint | number;
  leadTimeDays: number;
};
export type ComparedOffer = Omit<RfqOffer, "unitPriceCents"> & {
  /** Prix unitaire en centimes, chaîne de chiffres. */
  unitPriceCents: string;
  /** Prix unitaire × quantité demandée, en centimes, sous forme de chaîne (évite toute perte de précision). */
  totalCents: string;
  cheapest: boolean;
  fastest: boolean;
  /** Écart de prix unitaire avec la moins chère, en centimes (« 0 » pour la moins chère). */
  extraCents: string;
};

export const compareOffers = (offers: RfqOffer[], quantity: number): ComparedOffer[] => {
  if (offers.length === 0) return [];
  const qty = BigInt(Math.max(0, Math.trunc(quantity)));
  const priced = offers.map((o) => ({ o, price: BigInt(o.unitPriceCents) }));
  const minPrice = priced.reduce((m, x) => (x.price < m ? x.price : m), priced[0]!.price);
  const minLead = Math.min(...offers.map((o) => o.leadTimeDays));
  return [...priced]
    .sort(
      (a, b) =>
        (a.price < b.price ? -1 : a.price > b.price ? 1 : 0) ||
        a.o.leadTimeDays - b.o.leadTimeDays ||
        a.o.id.localeCompare(b.o.id),
    )
    .map(({ o, price }) => ({
      ...o,
      unitPriceCents: price.toString(),
      totalCents: (price * qty).toString(),
      cheapest: price === minPrice,
      fastest: o.leadTimeDays === minLead,
      extraCents: (price - minPrice).toString(),
    }));
};
