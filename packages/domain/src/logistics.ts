import type { Centimes } from "./money";

/**
 * Interfaces logistiques communes (docs/LOGISTIQUE.md). Aucune implémentation, aucun partenaire,
 * aucun tarif en E1. Défaut sûr : mono-boutique (D-V5).
 */
export type FulfilmentMode = "direct" | "consolidated" | "separate" | "scheduled_round" | "pickup";

export type LogisticsQuote = {
  id: string;
  mode: FulfilmentMode;
  totalCost: Centimes;
  costBreakdown: ReadonlyArray<{ label: string; amount: Centimes }>;
  estimatedDeliveryDays: { min: number; max: number } | null;
  expiresAt: string;
  requiresExplicitConsent: boolean;
};

export type EligibilityResult =
  { eligible: true; quotes: readonly LogisticsQuote[] } | { eligible: false; reason: string };

export type CartShape = {
  storeIds: readonly string[];
  destinationRef: string;
  segment: "b2c" | "b2b";
};

export interface LogisticsEligibilityService {
  /** Seule autorité : le serveur. Revalidé atomiquement à la confirmation. */
  evaluate(cart: CartShape): Promise<EligibilityResult>;
}

/** Règle D-V5 appliquée côté client uniquement pour l'affichage; le serveur décide. */
export const isSingleStoreCart = (cart: CartShape): boolean => new Set(cart.storeIds).size <= 1;
