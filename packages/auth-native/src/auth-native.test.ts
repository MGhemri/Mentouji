import { describe, expect, it } from "vitest";
import { chunkedSecureStorage, createMobileSupabase, type SecureKeyValue } from "./index";

const memory = (): SecureKeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => {
      if (v.length > 2048) throw new Error("valeur trop grande pour le coffre");
      data.set(k, v);
    },
    deleteItem: async (k) => void data.delete(k),
  };
};

describe("stockage sécurisé fragmenté", () => {
  it("restitue une session de 10 Ko malgré la limite de 2 Ko par valeur", async () => {
    const m = memory();
    const s = chunkedSecureStorage(m);
    const big = JSON.stringify({ access_token: "a".repeat(5000), refresh_token: "é".repeat(5000) });
    await s.setItem("sb-session", big);
    expect(await s.getItem("sb-session")).toBe(big);
    expect([...m.data.values()].every((v) => v.length <= 2048)).toBe(true);
  });
  it("réécriture plus courte : aucun fragment obsolète", async () => {
    const m = memory();
    const s = chunkedSecureStorage(m);
    await s.setItem("k", "x".repeat(6000));
    await s.setItem("k", "court");
    expect(await s.getItem("k")).toBe("court");
    expect([...m.data.keys()].sort()).toEqual(["k.0", "k.n"]);
  });
  it("déconnexion : tout est effacé du coffre", async () => {
    const m = memory();
    const s = chunkedSecureStorage(m);
    await s.setItem("k", "x".repeat(6000));
    await s.removeItem("k");
    expect(m.data.size).toBe(0);
    expect(await s.getItem("k")).toBeNull();
  });
  it("fragment manquant ou compteur altéré : pas de session (jamais de session tronquée)", async () => {
    const m = memory();
    const s = chunkedSecureStorage(m);
    await s.setItem("k", "x".repeat(6000));
    m.data.delete("k.1");
    expect(await s.getItem("k")).toBeNull();
    m.data.set("k.n", "abc");
    expect(await s.getItem("k")).toBeNull();
  });
});

describe("client mobile", () => {
  it("refuse une clé de service", () => {
    const jwt = `x.${btoa(JSON.stringify({ role: "service_role" }))}.y`;
    expect(() =>
      createMobileSupabase({ url: "http://localhost:54321", anonKey: jwt, storage: memory() }),
    ).toThrow(/service/i);
  });
  it("accepte une clé publique", () => {
    const jwt = `x.${btoa(JSON.stringify({ role: "anon" }))}.y`;
    expect(
      createMobileSupabase({ url: "http://localhost:54321", anonKey: jwt, storage: memory() }),
    ).toBeDefined();
  });
});
