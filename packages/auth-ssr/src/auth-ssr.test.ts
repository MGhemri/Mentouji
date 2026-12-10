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
  it("bloque au-delà de la limite puis libère après la fenêtre", () => {
    let t = 0;
    const rl = createRateLimiter(memoryStore(), { limit: 3, windowMs: 60_000 }, () => t);
    const k = rateLimitKey("login", " Ali@Example.com ", "1.2.3.4");
    expect([1, 2, 3].map(() => rl(k).allowed)).toEqual([true, true, true]);
    const blocked = rl(k);
    expect(blocked).toMatchObject({ allowed: false, remaining: 0 });
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    t = 61_000;
    expect(rl(k).allowed).toBe(true);
  });
  it("clés indépendantes (autre IP ou autre action)", () => {
    const rl = createRateLimiter(memoryStore(), { limit: 1, windowMs: 1000 }, () => 0);
    expect(rl(rateLimitKey("login", "a", "1")).allowed).toBe(true);
    expect(rl(rateLimitKey("login", "a", "2")).allowed).toBe(true);
    expect(rl(rateLimitKey("reset", "a", "1")).allowed).toBe(true);
    expect(rl(rateLimitKey("login", "a", "1")).allowed).toBe(false);
  });
  it("normalise l'identifiant (pas de contournement par la casse)", () => {
    expect(rateLimitKey("login", " A@B.com", "ip")).toBe(rateLimitKey("login", "a@b.COM ", "ip"));
  });
  it("tient sous 5000 requêtes concurrentes sur une même clé", () => {
    const rl = createRateLimiter(memoryStore(), { limit: 100, windowMs: 60_000 }, () => 0);
    const ok = Array.from({ length: 5000 }, () => rl("k").allowed).filter(Boolean).length;
    expect(ok).toBe(100);
  });
  it("refuse une règle invalide", () =>
    expect(() => createRateLimiter(memoryStore(), { limit: 0, windowMs: 1 })).toThrow());
});
