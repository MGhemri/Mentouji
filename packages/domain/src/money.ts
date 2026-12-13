/** Argent exact : entiers en centimes de DZD. Aucun flottant (AGENTS.md #5). */
export type Centimes = bigint;

export const CURRENCY = "DZD" as const;

export const toCentimes = (value: bigint | number | string): Centimes => {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new RangeError("Montant non entier : utiliser des centimes entiers.");
  }
  if (typeof value === "string" && !/^-?\d+$/.test(value)) {
    throw new RangeError("Montant invalide : entier en centimes attendu.");
  }
  return BigInt(value);
};

export const addMoney = (a: Centimes, b: Centimes): Centimes => a + b;

/**
 * Affichage uniquement. Le calcul de référence reste côté serveur.
 * `locale` ex. "fr-DZ" ou "ar-DZ"; le symbole local est fourni par Intl.
 */
export const formatDinar = (amount: Centimes, locale: string): string => {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  // Partie entière et centimes formatés séparément : aucun passage par un flottant, donc exact même au-delà de 2^53.
  const units = new Intl.NumberFormat(locale).format(abs / 100n);
  const decimal =
    new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === "decimal")?.value ??
    ",";
  const cents = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(
    Number(abs % 100n),
  );
  return `${negative ? "-" : ""}${units}${decimal}${cents} ${locale.startsWith("ar") ? "دج" : "DA"}`;
};

/** Saisie en dinars (« 12,50 » ou « 12.5 ») → centimes entiers, sans flottant ; null si invalide ou nulle. */
export const parseDinarToCentimes = (raw: string): Centimes | null => {
  const m = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!m) return null;
  const cents = BigInt(m[1] as string) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0");
  return cents > 0n ? cents : null;
};

/** Prix de livraison saisi en dinars : vide = non livré (null) ; « 0 » = livraison offerte ; sinon centimes ; "invalid" si illisible. */
export const parseFeeInput = (raw: string): Centimes | null | "invalid" => {
  const v = raw.trim();
  if (v === "") return null;
  if (/^0+(?:[.,]0{1,2})?$/.test(v)) return 0n;
  return parseDinarToCentimes(v) ?? "invalid";
};
