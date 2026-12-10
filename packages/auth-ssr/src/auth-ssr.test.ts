import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createRateLimiter,
  guard,
  hardenCookieOptions,
  memoryStore,
  rateLimitKey,
  resolveSession,
  createServerSupabase,
  supabaseRateLimitStore,
  safeRedirectPath,
  isSameOrigin,
  parseOtpType,
  accountKey,
  ipKey,
  checkAll,
} from "./index";

const fakeClient = (getUser: unknown, aal: "aal1" | "aal2" = "aal1") =>
  ({
    auth: {
      getUser: vi.fn(async () => getUser),
      mfa: { getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: aal } })) },
    },
  }) as unknown as SupabaseClient;

describe("cookies de session", () => {
  it("impose HttpOnly, SameSite et Secure, même si la bibliothèque demande moins", () => {
    const o = hardenCookieOptions(
      { httpOnly: false, sameSite: "none", secure: false, maxAge: 10 },
      { secure: true },
    );
    expect(o).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 10,
    });
  });
  it("conserve strict si demandé", () => {
    expect(hardenCookieOptions({ sameSite: "strict" }, { secure: true }).sameSite).toBe("strict");
  });
  it("refuse une clé de service", () => {
    const jwt = `x.${btoa(JSON.stringify({ role: "service_role" }))}.y`;
    expect(() =>
      createServerSupabase({
        url: "http://localhost",
        anonKey: jwt,
        cookies: { getAll: () => [], setAll: () => {} },
      }),
    ).toThrow(/service/i);
  });
});

describe("résolution de session (serveur)", () => {
  it("utilise getUser (vérifié serveur) et reporte aal2", async () => {
    const c = fakeClient({ data: { user: { id: "u1" } }, error: null }, "aal2");
    const r = await resolveSession(c);
    expect(r).toMatchObject({ status: "authenticated", aal: "aal2" });
    expect(c.auth.getUser).toHaveBeenCalledOnce();
  });
  it("cookie falsifié, expiré ou révoqué : anonyme", async () => {
    const r = await resolveSession(
      fakeClient({ data: { user: null }, error: { status: 401, message: "invalid JWT" } }),
    );
    expect(r).toEqual({ status: "anonymous" });
  });
  it("indisponibilité du service d'auth : erreur, jamais un accès accordé", async () => {
    const r = await resolveSession(
      fakeClient({ data: { user: null }, error: { status: 503, message: "down" } }),
    );
    expect(r.status).toBe("error");
    expect(guard(r, { requireMfa: false })).toEqual({ allow: false, reason: "unavailable" });
  });
});

describe("garde serveur (refus par défaut)", () => {
  const user = { id: "u" } as never;
  it("anonyme refusé", () =>
    expect(guard({ status: "anonymous" }, { requireMfa: false })).toMatchObject({
      allow: false,
      reason: "unauthenticated",
    }));
  it("rôle interne en aal1 refusé", () =>
    expect(
      guard({ status: "authenticated", user, aal: "aal1" }, { requireMfa: true }),
    ).toMatchObject({ allow: false, reason: "mfa_required" }));
  it("rôle interne en aal2 accepté", () =>
    expect(guard({ status: "authenticated", user, aal: "aal2" }, { requireMfa: true }).allow).toBe(
      true,
    ));
  it("utilisateur standard en aal1 accepté", () =>
    expect(guard({ status: "authenticated", user, aal: "aal1" }, { requireMfa: false }).allow).toBe(
      true,
    ));
});

describe("limitation de débit", () => {
  it("bloque au-delà de la limite puis libère après la fenêtre", async () => {
    let t = 0;
    const rl = createRateLimiter(
      memoryStore(() => t),
      { limit: 3, windowMs: 60_000 },
    );
    const k = rateLimitKey("login", " Ali@Example.com ", "1.2.3.4");
    expect(await Promise.all([1, 2, 3].map(async () => (await rl(k)).allowed))).toEqual([
      true,
      true,
      true,
    ]);
    const blocked = await rl(k);
    expect(blocked).toMatchObject({ allowed: false, remaining: 0 });
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    t = 61_000;
    expect((await rl(k)).allowed).toBe(true);
  });
  it("clés indépendantes (autre IP ou autre action)", async () => {
    const rl = createRateLimiter(
      memoryStore(() => 0),
      { limit: 1, windowMs: 1000 },
    );
    expect((await rl(rateLimitKey("login", "a", "1"))).allowed).toBe(true);
    expect((await rl(rateLimitKey("login", "a", "2"))).allowed).toBe(true);
    expect((await rl(rateLimitKey("reset", "a", "1"))).allowed).toBe(true);
    expect((await rl(rateLimitKey("login", "a", "1"))).allowed).toBe(false);
  });
  it("normalise l'identifiant (pas de contournement par la casse)", () => {
    expect(rateLimitKey("login", " A@B.com", "ip")).toBe(rateLimitKey("login", "a@b.COM ", "ip"));
  });
  it("magasin indisponible : fermé par défaut, ouvert seulement sur demande explicite", async () => {
    const broken = {
      hit: async () => {
        throw new Error("down");
      },
    };
    expect((await createRateLimiter(broken, { limit: 1, windowMs: 1000 })("k")).allowed).toBe(
      false,
    );
    expect(
      (await createRateLimiter(broken, { limit: 1, windowMs: 1000 }, { failOpen: true })("k"))
        .allowed,
    ).toBe(true);
  });
  it("magasin Supabase : traduit la réponse RPC et échoue fermé sur erreur", async () => {
    const ok = {
      rpc: vi.fn(async () => ({
        data: [{ allowed: false, remaining: 0, retry_after_seconds: 12 }],
        error: null,
      })),
    } as unknown as SupabaseClient;
    expect(await supabaseRateLimitStore(ok).hit("k", { limit: 1, windowMs: 60_000 })).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 12,
    });
    expect(ok.rpc).toHaveBeenCalledWith("rate_limit_hit", {
      p_key: "k",
      p_limit: 1,
      p_window_seconds: 60,
    });
    const ko = {
      rpc: vi.fn(async () => ({ data: null, error: { message: "x" } })),
    } as unknown as SupabaseClient;
    expect(
      (await createRateLimiter(supabaseRateLimitStore(ko), { limit: 1, windowMs: 1000 })("k"))
        .allowed,
    ).toBe(false);
  });
  it("refuse une règle invalide", () =>
    expect(() => createRateLimiter(memoryStore(), { limit: 0, windowMs: 1 })).toThrow());
});

describe("redirections et CSRF", () => {
  it("n'accepte que des chemins relatifs du même site", () => {
    expect(safeRedirectPath("/fr/espace/BUYER?x=1", "/fr")).toBe("/fr/espace/BUYER?x=1");
    for (const bad of [
      "https://evil.test",
      "//evil.test",
      "/\\evil.test",
      "javascript:alert(1)",
      "/fr\r\nSet-Cookie: x=1",
      "",
      null,
      undefined,
    ])
      expect(safeRedirectPath(bad as string, "/fr")).toBe("/fr");
  });
  it("déconnexion : même origine exigée", () => {
    const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
    expect(isSameOrigin(h({ origin: "https://app.test" }), "https://app.test")).toBe(true);
    expect(isSameOrigin(h({ origin: "https://evil.test" }), "https://app.test")).toBe(false);
    expect(isSameOrigin(h({}), "https://app.test")).toBe(false);
    expect(isSameOrigin(h({ "sec-fetch-site": "same-origin" }), "https://app.test")).toBe(true);
    expect(isSameOrigin(h({ "sec-fetch-site": "cross-site" }), "https://app.test")).toBe(false);
  });
  it("types de lien e-mail connus uniquement", () => {
    expect(parseOtpType("recovery")).toBe("recovery");
    expect(parseOtpType("admin")).toBeNull();
    expect(parseOtpType(null)).toBeNull();
  });
});

describe("limitation compte + IP", () => {
  it("la rotation d'IP n'évite pas le plafond du compte", async () => {
    const store = memoryStore(() => 0);
    const acct = createRateLimiter(store, { limit: 3, windowMs: 1000 });
    const ip = createRateLimiter(store, { limit: 100, windowMs: 1000 });
    const attempt = (addr: string) =>
      checkAll([
        { limiter: acct, key: accountKey("login", "Victime@x.test") },
        { limiter: ip, key: ipKey("login", addr) },
      ]);
    const out = [];
    for (let i = 0; i < 6; i++) out.push((await attempt(`10.0.0.${i}`)).allowed);
    expect(out).toEqual([true, true, true, false, false, false]);
  });
  it("le bourrage d'identifiants depuis une IP est stoppé même sur des comptes différents", async () => {
    const store = memoryStore(() => 0);
    const acct = createRateLimiter(store, { limit: 5, windowMs: 1000 });
    const ip = createRateLimiter(store, { limit: 4, windowMs: 1000 });
    const out = [];
    for (let i = 0; i < 6; i++)
      out.push(
        (
          await checkAll([
            { limiter: acct, key: accountKey("login", `u${i}@x.test`) },
            { limiter: ip, key: ipKey("login", "1.1.1.1") },
          ])
        ).allowed,
      );
    expect(out).toEqual([true, true, true, true, false, false]);
  });
});
