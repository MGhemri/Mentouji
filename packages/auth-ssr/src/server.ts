import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hardenCookies, type CookieToSet } from "./cookies";

export type CookieAdapter = {
  getAll: () => { name: string; value: string }[];
  setAll: (cookies: CookieToSet[]) => void;
};

export type ServerSupabaseConfig = {
  url: string;
  /** Clé publique (anon / publishable). Jamais la clé de service. */
  anonKey: string;
  cookies: CookieAdapter;
  /** `false` uniquement pour le développement local en HTTP. */
  secure?: boolean;
};

/** Client Supabase côté serveur : les cookies de session sont réécrits avec des attributs durcis. */
export const createServerSupabase = (config: ServerSupabaseConfig): SupabaseClient => {
  if (decodeRole(config.anonKey) === "service_role") {
    throw new Error("La clé de service ne doit jamais être utilisée par l'application web.");
  }
  const secure = config.secure ?? true;
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => config.cookies.getAll(),
      setAll: (cookies) =>
        config.cookies.setAll(hardenCookies(cookies as CookieToSet[], { secure })),
    },
  });
};

const decodeRole = (jwt: string): string | undefined => {
  try {
    const payload = JSON.parse(
      atob((jwt.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/")),
    ) as { role?: string };
    return payload.role;
  } catch {
    return undefined;
  }
};
