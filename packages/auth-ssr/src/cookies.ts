/** Options de cookie de session durcies : jamais lisibles par le JavaScript client, HTTPS en production. */
export type CookieOptions = {
  path?: string;
  domain?: string;
  maxAge?: number;
  expires?: Date;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none" | boolean;
};

export type CookieToSet = { name: string; value: string; options?: CookieOptions };

/**
 * Impose HttpOnly, SameSite=Lax (Strict refusé : casse les retours de liens e-mail) et Secure hors développement local.
 * `none` est ramené à `lax` : aucune intégration tierce n'a besoin de ces cookies.
 */
export const hardenCookieOptions = (
  options: CookieOptions | undefined,
  { secure }: { secure: boolean },
): CookieOptions => ({
  ...options,
  path: options?.path ?? "/",
  httpOnly: true,
  secure,
  sameSite: options?.sameSite === "strict" ? "strict" : "lax",
});

export const hardenCookies = (cookies: CookieToSet[], env: { secure: boolean }): CookieToSet[] =>
  cookies.map((c) => ({ ...c, options: hardenCookieOptions(c.options, env) }));
