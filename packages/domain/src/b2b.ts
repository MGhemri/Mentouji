/**
 * Contrats et invariants purs de Mentouji Business (docs/B2B.md). E1 : aucune valeur commerciale ici
 * (prix, MOQ, durées, taxes viennent de la configuration versionnée et des offres des vendeurs).
 */

/** Visibilité d'une offre : B2C, B2B ou les deux (choix du vendeur). */
export type OfferAudience = "b2c" | "b2b" | "both";
export const audienceAllows = (
  audience: OfferAudience,
  buyerKind: "individual" | "business",
): boolean =>
  audience === "both" ||
  (audience === "b2c" && buyerKind === "individual") ||
  (audience === "b2b" && buyerKind === "business");

/** Palier de prix en centimes DZD (entiers), par quantité minimale incluse et maximale incluse (null = sans plafond). */
export type PriceTier = { minQty: number; maxQty: number | null; unitPriceCents: bigint };

/** Paliers déterministes non chevauchants, sans trou, croissants ; renvoie la liste des erreurs (vide = valide). */
export const validatePriceTiers = (tiers: readonly PriceTier[]): string[] => {
  const errors: string[] = [];
  if (tiers.length === 0) return ["Au moins un palier est requis."];
  const sorted = [...tiers].sort((a, b) => a.minQty - b.minQty);
  sorted.forEach((t, i) => {
    if (!Number.isInteger(t.minQty) || t.minQty < 1)
      errors.push(`Palier ${i + 1} : quantité minimale invalide.`);
    if (t.maxQty !== null && (!Number.isInteger(t.maxQty) || t.maxQty < t.minQty))
      errors.push(`Palier ${i + 1} : quantité maximale invalide.`);
    if (t.unitPriceCents < 0n) errors.push(`Palier ${i + 1} : prix négatif.`);
    const next = sorted[i + 1];
    if (t.maxQty === null && next)
      errors.push(`Palier ${i + 1} : sans plafond mais suivi d'un autre palier.`);
    if (t.maxQty !== null && next) {
      if (next.minQty <= t.maxQty) errors.push(`Paliers ${i + 1} et ${i + 2} : chevauchement.`);
      else if (next.minQty !== t.maxQty + 1)
        errors.push(`Paliers ${i + 1} et ${i + 2} : trou de quantités.`);
    }
  });
  return errors;
};

export const unitPriceFor = (tiers: readonly PriceTier[], qty: number): bigint | null =>
  tiers.find((t) => qty >= t.minQty && (t.maxQty === null || qty <= t.maxQty))?.unitPriceCents ??
  null;

/** Quantité commandable : MOQ respecté et multiple du conditionnement (quantité par colis). */
export const validateQuantity = (
  qty: number,
  rule: { moq: number; packSize: number },
): string[] => {
  const errors: string[] = [];
  if (!Number.isInteger(qty) || qty < 1) errors.push("Quantité invalide.");
  else {
    if (qty < rule.moq) errors.push("Quantité inférieure au minimum de commande (MOQ).");
    if (rule.packSize > 1 && qty % rule.packSize !== 0)
      errors.push("La quantité doit être un multiple du conditionnement.");
  }
  return errors;
};

/** Devis versionné : toute modification crée une nouvelle version et exige un nouveau consentement. */
export type QuoteStatus = "draft" | "sent" | "accepted" | "declined" | "expired" | "superseded";
export type QuoteVersion = {
  quoteId: string;
  version: number;
  status: QuoteStatus;
  validUntil: string; // ISO UTC
  recipientOrgId: string; // prix négociés visibles uniquement du destinataire
  totalCents: bigint;
};

export type AcceptResult =
  { ok: true } | { ok: false; reason: "not_recipient" | "not_current" | "not_sent" | "expired" };

/**
 * Règle d'acceptation (appliquée de façon atomique côté serveur ; ici la règle pure, testable) :
 * seule la version COURANTE d'un devis ENVOYÉ, non expiré, par l'organisation destinataire peut être acceptée.
 */
export const canAcceptQuote = (
  quote: QuoteVersion,
  currentVersion: number,
  actorOrgId: string,
  now: Date,
): AcceptResult => {
  if (quote.recipientOrgId !== actorOrgId) return { ok: false, reason: "not_recipient" };
  if (quote.version !== currentVersion || quote.status === "superseded")
    return { ok: false, reason: "not_current" };
  if (quote.status !== "sent") return { ok: false, reason: "not_sent" };
  if (new Date(quote.validUntil).getTime() <= now.getTime())
    return { ok: false, reason: "expired" };
  return { ok: true };
};

/** Appel d'offres (P1) : états et transitions autorisées. Aucun engagement avant acceptation explicite. */
export type RfqStatus = "draft" | "published" | "closed" | "awarded" | "cancelled";
export const RFQ_TRANSITIONS: Record<RfqStatus, readonly RfqStatus[]> = {
  draft: ["published", "cancelled"],
  published: ["closed", "cancelled"],
  closed: ["awarded", "cancelled"],
  awarded: [],
  cancelled: [],
};
export const canTransitionRfq = (from: RfqStatus, to: RfqStatus): boolean =>
  RFQ_TRANSITIONS[from].includes(to);

/** Prospect B2B (CRM) : parcours ordonné ; « perdu » possible depuis tout état non final. */
export const CRM_STAGES = [
  "identified",
  "contacted",
  "qualified",
  "dossier",
  "active",
  "first_order",
  "recurring",
] as const;
export type CrmStage = (typeof CRM_STAGES)[number] | "lost";
export const canAdvanceCrm = (from: CrmStage, to: CrmStage): boolean => {
  if (from === "lost" || from === "recurring") return false;
  if (to === "lost") return true;
  if (to === "recurring" && from !== "first_order") return false;
  const i = CRM_STAGES.indexOf(from as (typeof CRM_STAGES)[number]);
  const j = CRM_STAGES.indexOf(to as (typeof CRM_STAGES)[number]);
  return j === i + 1;
};
