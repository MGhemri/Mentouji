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
