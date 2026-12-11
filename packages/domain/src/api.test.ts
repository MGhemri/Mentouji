import { describe, expect, it } from "vitest";
import {
  mapDbError,
  parseIdempotencyKey,
  parsePage,
  requestIdFrom,
  toErrorBody,
  httpStatusFor,
} from "./api";

describe("contrat d'API /v1", () => {
  it("traduit les erreurs PostgreSQL en codes stables", () => {
    expect(mapDbError("42501", "Permission requise")).toBe("forbidden");
    expect(mapDbError("42501", "Authentification requise")).toBe("unauthenticated");
    expect(mapDbError("P0002", "Introuvable")).toBe("not_found");
    expect(mapDbError("23514", "Motif obligatoire")).toBe("validation_failed");
    expect(mapDbError("23505", "Conflit")).toBe("conflict");
    expect(mapDbError("23505", "Clé d'idempotence réutilisée avec une requête différente")).toBe(
      "idempotency_key_reused",
    );
    expect(mapDbError("XX000", "boom")).toBe("internal");
    expect(mapDbError(undefined, "x")).toBe("internal");
  });
  it("n'expose jamais le détail d'une erreur interne", () => {
    const b = toErrorBody("internal", 'relation "secret" does not exist', "req-12345678");
    expect(b.error.message).toBe("Erreur interne.");
    expect(JSON.stringify(b)).not.toMatch(/secret/);
  });
  it("statuts HTTP stables", () => {
    expect([
      httpStatusFor("forbidden"),
      httpStatusFor("unauthenticated"),
      httpStatusFor("conflict"),
      httpStatusFor("rate_limited"),
    ]).toEqual([403, 401, 409, 429]);
  });
  it("identifiant de requête : repris s'il est sûr, sinon régénéré (injection de journaux refusée)", () => {
    expect(requestIdFrom("abc-12345678", () => "gen")).toBe("abc-12345678");
    expect(requestIdFrom("a\nb: injecté", () => "gen")).toBe("gen");
    expect(requestIdFrom(null, () => "gen")).toBe("gen");
  });
  it("clé d'idempotence : format borné", () => {
    expect(parseIdempotencyKey("order-2026-12-10-abc")).not.toBeNull();
    expect(parseIdempotencyKey("court")).toBeNull();
    expect(parseIdempotencyKey("x".repeat(200))).toBeNull();
    expect(parseIdempotencyKey("a b c d e f g h")).toBeNull();
  });
  it("pagination et tri à liste blanche", () => {
    const rules = {
      maxLimit: 50,
      defaultLimit: 20,
      sortable: ["name", "created_at"],
      defaultSort: "created_at",
    };
    expect(parsePage({}, rules)).toEqual({
      ok: true,
      page: { limit: 20, offset: 0, sort: "created_at", dir: "asc" },
    });
    expect(parsePage({ limit: "51" }, rules).ok).toBe(false);
    expect(parsePage({ limit: "0" }, rules).ok).toBe(false);
    expect(parsePage({ offset: "-1" }, rules).ok).toBe(false);
    expect(parsePage({ sort: "password; drop table" }, rules).ok).toBe(false);
    expect(parsePage({ dir: "up" }, rules).ok).toBe(false);
    expect(parsePage({ sort: "name", dir: "desc", limit: "5", offset: "10" }, rules)).toEqual({
      ok: true,
      page: { limit: 5, offset: 10, sort: "name", dir: "desc" },
    });
  });
});

import { fetchCatalogue } from "./catalogue-client";
import { fetchMyOrders, refreshSession, signInWithPassword } from "./auth-client";
describe("fetchCatalogue (client mobile)", () => {
  const cfg = { url: "https://x.test/", anonKey: "pub" };
  const res = (body: unknown, ok = true) =>
    (async () => ({ ok, json: async () => body }) as Response) as typeof fetch;
  it("liste prête, vide, refusée, injoignable, corps invalide", async () => {
    expect(
      (await fetchCatalogue(cfg, res([{ id: "1", name_fr: "Miel", name_ar: null }]))).state,
    ).toBe("ready");
    expect((await fetchCatalogue(cfg, res([]))).state).toBe("empty");
    expect((await fetchCatalogue(cfg, res({ message: "x" }, false))).state).toBe("error");
    expect((await fetchCatalogue(cfg, res({ not: "array" }))).state).toBe("error");
    expect(
      (
        await fetchCatalogue(cfg, (async () => {
          throw new Error("réseau");
        }) as typeof fetch)
      ).state,
    ).toBe("offline");
  });
  it("n'envoie que la clé publique et encode l'URL sans double barre", async () => {
    let seen: { url: string; headers: Record<string, string> } | undefined;
    await fetchCatalogue(cfg, (async (u: string, init?: { headers?: Record<string, string> }) => {
      seen = { url: u, headers: init?.headers ?? {} };
      return { ok: true, json: async () => [] } as Response;
    }) as unknown as typeof fetch);
    expect(seen?.url).toBe(
      "https://x.test/rest/v1/products?select=id,name_fr,name_ar&order=created_at.desc&limit=20",
    );
    expect(Object.keys(seen!.headers)).toEqual(["apikey", "accept"]);
  });
});

describe("client d'authentification mobile (fetch injecté)", () => {
  const cfg = { url: "http://x.test/", anonKey: "pub" };
  const ok = (body: unknown, status = 200) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it("connexion réussie : session complète, URL sans double barre, clé publique envoyée", async () => {
    let seen: { url: string; key: string } | undefined;
    const f = (async (url: string, init: RequestInit) => {
      seen = { url, key: (init.headers as Record<string, string>).apikey! };
      return new Response(
        JSON.stringify({
          access_token: "a",
          refresh_token: "r",
          expires_in: 100,
          user: { id: "u1" },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const r = await signInWithPassword(cfg, { email: "a@b.test", password: "x" }, f);
    expect(r.ok && r.session).toMatchObject({ accessToken: "a", refreshToken: "r", userId: "u1" });
    expect(seen).toEqual({ url: "http://x.test/auth/v1/token?grant_type=password", key: "pub" });
  });
  it("échecs : identifiants refusés, service indisponible, réseau, réponse incomplète", async () => {
    const creds = { email: "a@b.test", password: "x" };
    expect(await signInWithPassword(cfg, creds, ok({ error: "x" }, 400))).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await signInWithPassword(cfg, creds, ok({}, 503))).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(await signInWithPassword(cfg, creds, ok({ access_token: "a" }))).toEqual({
      ok: false,
      reason: "unavailable",
    });
    const down = (async () => {
      throw new Error("net");
    }) as unknown as typeof fetch;
    expect(await signInWithPassword(cfg, creds, down)).toEqual({ ok: false, reason: "offline" });
    expect(await refreshSession(cfg, "r", ok({ error: "x" }, 400))).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
  it("commandes : jeton porteur envoyé ; vide, interdit, erreur, hors ligne traduits en états d'écran", async () => {
    let auth = "";
    const f = (async (_u: string, init: RequestInit) => {
      auth = (init.headers as Record<string, string>).authorization!;
      return new Response(
        JSON.stringify([
          { id: "o1", status: "paid_simulated", total_cents: 1000, created_at: "2026-12-01" },
        ]),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const r = await fetchMyOrders(cfg, "tok", f);
    expect(r.state).toBe("ready");
    expect(auth).toBe("Bearer tok");
    expect((await fetchMyOrders(cfg, "t", ok([]))).state).toBe("empty");
    expect((await fetchMyOrders(cfg, "t", ok({}, 401))).state).toBe("forbidden");
    expect((await fetchMyOrders(cfg, "t", ok({}, 500))).state).toBe("error");
    expect((await fetchMyOrders(cfg, "t", ok({ not: "array" }))).state).toBe("error");
    const down = (async () => {
      throw new Error("net");
    }) as unknown as typeof fetch;
    expect((await fetchMyOrders(cfg, "t", down)).state).toBe("offline");
  });
});
