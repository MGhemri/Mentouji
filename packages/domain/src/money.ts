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
  // Aucun BigInt n'est transmis à Intl (non pris en charge partout, ex. Hermes) ni converti en flottant :
  // la partie entière est découpée en tranches de 3 chiffres, chacune formatée comme un petit nombre exact.
  const nf = (min: number) => new Intl.NumberFormat(locale, { minimumIntegerDigits: min });
  // Séparateurs lus sur un échantillon formaté (aucune API facultative : formatToParts n'existe pas partout).
  const digitSet = new Set(Array.from({ length: 10 }, (_, d) => nf(1).format(d)));
  const sample = Array.from(new Intl.NumberFormat(locale).format(1000000.1));
  const seps: string[] = [];
  let run = "";
  for (const ch of sample) {
    if (digitSet.has(ch)) {
      if (run) seps.push(run);
      run = "";
    } else run += ch;
  }
  const group = seps[0] ?? " ";
  const decimal = seps[seps.length - 1] ?? ",";
  const digits = (abs / 100n).toString();
  const chunks: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) {
    const chunk = digits.slice(Math.max(0, end - 3), end);
    chunks.unshift(nf(chunk.length).format(Number(chunk)));
  }
  const units = chunks.join(group);
  const cents = nf(2).format(Number(abs % 100n));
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
