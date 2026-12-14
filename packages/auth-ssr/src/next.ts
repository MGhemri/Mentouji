import { NextResponse, type NextRequest } from "next/server";
import { cookies, headers } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "./server";
import { clientIp, isSameOrigin, parseOtpType, safeRedirectPath } from "./safe";
import {
  createRateLimiter,
  memoryStore,
  accountKey,
  checkAll,
  ipKey,
  supabaseRateLimitStore,
  type RateLimitRule,
} from "./rate-limit";
import type { CookieToSet } from "./cookies";

export type PublicAuthEnv = { url: string; anonKey: string; secure: boolean };

export const readPublicEnv = (): PublicAuthEnv | null => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return { url, anonKey, secure: process.env.NODE_ENV === "production" };
};

/** Proxy Next (ex-middleware) : renouvelle la session et réécrit les cookies durcis. Sans configuration, ne fait rien. */
export const refreshSessionProxy = async (request: NextRequest): Promise<NextResponse> => {
  let response = NextResponse.next({ request });
  const env = readPublicEnv();
  if (!env) return response;
  const client = createServerSupabase({
    ...env,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list: CookieToSet[]) => {
        for (const c of list) request.cookies.set(c.name, c.value);
        response = NextResponse.next({ request });
        for (const c of list) response.cookies.set(c.name, c.value, c.options as never);
      },
    },
  });
  await client.auth.getUser(); // vérification serveur + renouvellement du jeton
  // Jamais de cache partagé pour une réponse liée à une session ; les pages anonymes restent cacheables.
  if (request.cookies.getAll().some((c) => c.name.startsWith("sb-")))
    response.headers.set("Cache-Control", "private, no-store");
  return response;
};

/** Client serveur lié aux cookies de la requête (Server Components, Server Actions, Route Handlers). */
export const serverSupabaseFromRequest = async (): Promise<SupabaseClient> => {
  const env = readPublicEnv();
  if (!env) throw new Error("Authentification non configurée.");
  const jar = await cookies();
  return createServerSupabase({
    ...env,
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list: CookieToSet[]) => {
        try {
          for (const c of list) jar.set(c.name, c.value, c.options as never);
        } catch {
          // Server Component en lecture seule : le renouvellement est assuré par le proxy.
        }
      },
    },
  });
};

/** Lien e-mail (confirmation, réinitialisation, invitation) : échange le jeton à usage unique contre une session. */
export const handleEmailConfirm = async (
  request: NextRequest,
  opts: { defaultNext: string; errorPath: string },
) => {
  const url = new URL(request.url);
  const code = url.searchParams.get("code"); // flux PKCE (lien passant par le serveur d'authentification)
  const tokenHash = url.searchParams.get("token_hash");
  const type = parseOtpType(url.searchParams.get("type"));
  const next = safeRedirectPath(url.searchParams.get("next"), opts.defaultNext);
  const fail = NextResponse.redirect(new URL(opts.errorPath, url.origin), 303);
  if (!readPublicEnv()) return fail; // refus explicite plutôt qu'une erreur 500
  const client = await serverSupabaseFromRequest();
  if (code) {
    const { error } = await client.auth.exchangeCodeForSession(code);
    return error ? fail : NextResponse.redirect(new URL(next, url.origin), 303);
  }
  if (!tokenHash || !type) return fail;
  const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) return fail;
  return NextResponse.redirect(new URL(next, url.origin), 303);
};

/** Déconnexion : POST uniquement, même origine, session révoquée côté serveur d'authentification (portée globale). */
export const handleSignOut = async (request: NextRequest, opts: { redirectTo: string }) => {
  const url = new URL(request.url);
  if (!isSameOrigin(request.headers, url.origin))
    return new NextResponse("Origine refusée", { status: 403 });
  if (readPublicEnv()) {
    const client = await serverSupabaseFromRequest();
    await client.auth.signOut({ scope: "global" });
  }
  return NextResponse.redirect(new URL(opts.redirectTo, url.origin), 303);
};

export type AuthRules = { perAccount: RateLimitRule; perIp: RateLimitRule };

/** Magasin de limitation : base partagée si l'identifiant serveur est présent, sinon mémoire (développement uniquement). */
export const rateLimitStoreFromEnv = () => {
  const env = readPublicEnv();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY; // serveur uniquement, jamais NEXT_PUBLIC
  if (env && serviceKey) {
    return supabaseRateLimitStore(
      createClient(env.url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    );
  }
  if (process.env.NODE_ENV === "production")
    throw new Error("Limitation de débit partagée non configurée.");
  return memoryStore();
};

const gate = async (action: string, identifier: string, rules: AuthRules) => {
  const ip = clientIp(await headers());
  const store = rateLimitStoreFromEnv();
  return checkAll([
    { limiter: createRateLimiter(store, rules.perAccount), key: accountKey(action, identifier) },
    { limiter: createRateLimiter(store, rules.perIp), key: ipKey(action, ip) },
  ]);
};

export const signInWithPassword = async (
  input: { email: string; password: string },
  rules: AuthRules,
): Promise<{ ok: true } | { ok: false; reason: "rate_limited" | "invalid" }> => {
  if (!(await gate("login", input.email, rules)).allowed)
    return { ok: false, reason: "rate_limited" };
  const client = await serverSupabaseFromRequest();
  const { error } = await client.auth.signInWithPassword(input);
  // Message identique pour mot de passe faux et compte inexistant : pas d'énumération.
  return error ? { ok: false, reason: "invalid" } : { ok: true };
};

export const requestPasswordReset = async (
  input: { email: string; redirectTo: string },
  rules: AuthRules,
): Promise<{ ok: boolean; reason?: "rate_limited" }> => {
  if (!(await gate("reset", input.email, rules)).allowed)
    return { ok: false, reason: "rate_limited" };
  const client = await serverSupabaseFromRequest();
  await client.auth.resetPasswordForEmail(input.email, { redirectTo: input.redirectTo });
  return { ok: true }; // réponse identique que le compte existe ou non
};

export type SignUpInput = {
  email: string;
  password: string;
  displayName: string;
  redirectTo: string;
};

/**
 * Inscription publique. Le serveur d'authentification renvoie la même réponse que l'adresse soit déjà connue ou non
 * (pas d'énumération de comptes) ; le rôle attribué est toujours BUYER (déclencheur en base), jamais déduit des données saisies.
 */
export const signUpWithPassword = async (
  input: SignUpInput,
  rules: AuthRules,
): Promise<{ ok: true } | { ok: false; reason: "rate_limited" | "weak" | "invalid" }> => {
  if (!(await gate("signup", input.email, rules)).allowed)
    return { ok: false, reason: "rate_limited" };
  const client = await serverSupabaseFromRequest();
  const { error } = await client.auth.signUp({
    email: input.email,
    password: input.password,
    options: { emailRedirectTo: input.redirectTo, data: { display_name: input.displayName } },
  });
  if (!error) return { ok: true };
  const code = (error as { code?: string }).code;
  return { ok: false, reason: code === "weak_password" ? "weak" : "invalid" };
};
