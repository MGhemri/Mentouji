/** Limiteur à fenêtre glissante, magasin interchangeable (mémoire en E2, table/Redis plus tard). Limites fournies par la configuration. */
export type RateLimitRule = { limit: number; windowMs: number };

export interface RateLimitStore {
  /** Enregistre un événement pour `key` et renvoie les horodatages encore dans la fenêtre. */
  hit(key: string, now: number, windowMs: number): number[];
}

export const memoryStore = (): RateLimitStore => {
  const hits = new Map<string, number[]>();
  return {
    hit(key, now, windowMs) {
      const kept = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      kept.push(now);
      hits.set(key, kept);
      return kept;
    },
  };
};

export type RateLimitDecision = { allowed: boolean; remaining: number; retryAfterSeconds: number };

export const createRateLimiter = (
  store: RateLimitStore,
  rule: RateLimitRule,
  clock: () => number = Date.now,
) => {
  if (rule.limit < 1 || rule.windowMs < 1) throw new Error("Règle de limitation invalide.");
  return (key: string): RateLimitDecision => {
    const now = clock();
    const inWindow = store.hit(key, now, rule.windowMs);
    if (inWindow.length <= rule.limit)
      return { allowed: true, remaining: rule.limit - inWindow.length, retryAfterSeconds: 0 };
    const oldest = inWindow[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000)),
    };
  };
};

/** Clé de limitation : action + identifiant normalisé + IP, pour ralentir sans énumérer les comptes. */
export const rateLimitKey = (action: string, identifier: string, ip: string): string =>
  `${action}:${identifier.trim().toLowerCase()}:${ip}`;
