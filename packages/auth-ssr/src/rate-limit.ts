import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Limitation de débit : l'état est dans un magasin interchangeable.
 * - `memoryStore` : tests et développement local uniquement (état propre à un processus, donc inefficace en architecture distribuée) ;
 * - `supabaseRateLimitStore` : état partagé en base via `public.rate_limit_hit` (atomique, multi-instances). À utiliser en production.
 * Les valeurs de limite viennent de la configuration de l'appelant, jamais d'une constante métier.
 */
export type RateLimitRule = { limit: number; windowMs: number };
export type RateLimitDecision = { allowed: boolean; remaining: number; retryAfterSeconds: number };

export interface RateLimitStore {
  hit(key: string, rule: RateLimitRule): Promise<RateLimitDecision>;
}

export const memoryStore = (clock: () => number = Date.now): RateLimitStore => {
  const hits = new Map<string, number[]>();
  return {
    async hit(key, { limit, windowMs }) {
      const now = clock();
      const kept = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      kept.push(now);
      hits.set(key, kept);
      if (kept.length <= limit)
        return { allowed: true, remaining: limit - kept.length, retryAfterSeconds: 0 };
      const oldest = kept[0] ?? now;
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      };
    },
  };
};

/** Client **serveur uniquement** (identifiant serveur de la plateforme, jamais exposé au navigateur). */
export const supabaseRateLimitStore = (serverClient: SupabaseClient): RateLimitStore => ({
  async hit(key, { limit, windowMs }) {
    const { data, error } = await serverClient.rpc("rate_limit_hit", {
      p_key: key,
      p_limit: limit,
      p_window_seconds: Math.max(1, Math.round(windowMs / 1000)),
    });
    if (error || !Array.isArray(data) || data.length !== 1)
      throw new Error("rate_limit_unavailable");
    const row = data[0] as { allowed: boolean; remaining: number; retry_after_seconds: number };
    return {
      allowed: row.allowed,
      remaining: row.remaining,
      retryAfterSeconds: row.retry_after_seconds,
    };
  },
});

/**
 * Applique la règle. Si le magasin est indisponible : **fermé par défaut** (refus) pour les actions sensibles
 * (connexion, réinitialisation), `failOpen: true` réservé aux actions de lecture à faible risque.
 */
export const createRateLimiter = (
  store: RateLimitStore,
  rule: RateLimitRule,
  opts: { failOpen?: boolean } = {},
) => {
  if (rule.limit < 1 || rule.windowMs < 1) throw new Error("Règle de limitation invalide.");
  return async (key: string): Promise<RateLimitDecision> => {
    try {
      return await store.hit(key, rule);
    } catch {
      return opts.failOpen
        ? { allowed: true, remaining: 0, retryAfterSeconds: 0 }
        : { allowed: false, remaining: 0, retryAfterSeconds: 30 };
    }
  };
};

/** Clé combinée action + identifiant normalisé + IP. */
export const rateLimitKey = (action: string, identifier: string, ip: string): string =>
  `${action}:${identifier.trim().toLowerCase()}:${ip}`;

/** Clé par compte : indépendante de l'IP, car l'en-tête X-Forwarded-For peut être falsifié hors proxy de confiance. */
export const accountKey = (action: string, identifier: string): string =>
  `${action}:acct:${identifier.trim().toLowerCase()}`;
/** Clé par adresse IP : freine le bourrage d'identifiants (credential stuffing) sur de nombreux comptes. */
export const ipKey = (action: string, ip: string): string => `${action}:ip:${ip}`;

/**
 * Exige que TOUTES les limites passent (compte ET IP). Les deux compteurs sont toujours incrémentés
 * afin qu'une rotation d'IP n'épargne pas le plafond du compte, ni l'inverse.
 */
export const checkAll = async (
  checks: { limiter: (key: string) => Promise<RateLimitDecision>; key: string }[],
): Promise<RateLimitDecision> => {
  const results = await Promise.all(checks.map((c) => c.limiter(c.key)));
  const blocked = results.filter((r) => !r.allowed);
  if (blocked.length === 0)
    return {
      allowed: true,
      remaining: Math.min(...results.map((r) => r.remaining)),
      retryAfterSeconds: 0,
    };
  return {
    allowed: false,
    remaining: 0,
    retryAfterSeconds: Math.max(...blocked.map((r) => r.retryAfterSeconds)),
  };
};
