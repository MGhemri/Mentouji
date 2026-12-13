import type { DeliveryQuote } from "./mobile-data";

/**
 * Ne retient que la réponse de la DERNIÈRE requête lancée : une réponse plus ancienne, arrivée après, ne doit pas écraser l'état courant
 * (changement rapide d'adresse, réseau lent). Usage : `const id = latest.next(); const r = await …; if (!latest.isCurrent(id)) return;`.
 */
export const createLatest = () => {
  let current = 0;
  return {
    next: () => (current += 1),
    isCurrent: (id: number) => id === current,
    /** Invalide tout ce qui est en vol (démontage, changement de contexte). */
    cancel: () => {
      current += 1;
    },
  };
};

export type QuotePhase = "idle" | "loading" | "ready" | "error";

/**
 * Peut-on confirmer la commande ? Seulement si l'adresse et le mode de paiement sont choisis, qu'aucune confirmation n'est en cours (double appui),
 * et que le frais de livraison applicable à CETTE adresse est connu ; une wilaya non desservie, un devis en cours de calcul ou en erreur bloquent.
 * Le serveur recalcule et revérifie tout à la commande : ce garde-fou évite d'afficher un montant faux ou périmé.
 */
export const checkoutGate = (s: {
  hasAddress: boolean;
  hasMethod: boolean;
  busy: boolean;
  phase: QuotePhase;
  quote: DeliveryQuote | null;
}): "ok" | "incomplete" | "busy" | "wait" | "unknown" | "unserved" => {
  if (s.busy) return "busy";
  if (!s.hasAddress || !s.hasMethod) return "incomplete";
  if (s.phase === "idle" || s.phase === "loading") return "wait";
  if (s.phase === "error" || !s.quote) return "unknown";
  if (s.quote.enabled && s.quote.feeCents === null) return "unserved";
  return "ok";
};
