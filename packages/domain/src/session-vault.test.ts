import { describe, expect, it } from "vitest";
import { createSessionVault, type KeyValueStore } from "./session-vault";

const memory = (seed: Record<string, string> = {}, failSet = false) => {
  const m = new Map(Object.entries(seed));
  const store: KeyValueStore = {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      if (failSet) throw new Error("coffre indisponible");
      m.set(k, v);
    },
    remove: async (k) => void m.delete(k),
  };
  return { m, store };
};
const session = {
  accessToken: "a".repeat(3000),
  refreshToken: "r".repeat(60),
  expiresAt: 1_900_000_000,
  userId: "u1",
};

describe("coffre de session mobile", () => {
  it("écrit en morceaux (jeton plus grand qu'une entrée) et relit à l'identique", async () => {
    const s = memory();
    const v = createSessionVault(s.store, null, 1000);
    await v.write("k", session);
    expect(Number(String(s.m.get("k.n")).split(".")[1])).toBeGreaterThan(3);
    expect(await v.read("k")).toEqual(session);
  });
  it("migre l'ancienne copie non chiffrée puis l'efface", async () => {
    const sec = memory();
    const old = memory({ k: JSON.stringify(session) });
    const v = createSessionVault(sec.store, old.store);
    expect(await v.read("k")).toEqual(session);
    expect(old.m.has("k")).toBe(false);
    expect(await createSessionVault(sec.store, null).read("k")).toEqual(session);
  });
  it("si le coffre refuse l'écriture, la session reste utilisable et la copie héritée est conservée", async () => {
    const sec = memory({}, true);
    const old = memory({ k: JSON.stringify(session) });
    const v = createSessionVault(sec.store, old.store);
    expect(await v.read("k")).toEqual(session);
    expect(old.m.has("k")).toBe(true);
  });
  it("la déconnexion efface le coffre et toute copie héritée", async () => {
    const sec = memory();
    const old = memory({ k: JSON.stringify(session) });
    const v = createSessionVault(sec.store, old.store);
    await v.write("k", session);
    old.m.set("k", JSON.stringify(session));
    await v.write("k", null);
    expect([...sec.m.keys()]).toEqual([]);
    expect(old.m.has("k")).toBe(false);
    expect(await v.read("k")).toBeNull();
  });
  it("renouvellement : une session plus courte remplace l'ancienne sans morceau résiduel", async () => {
    const s = memory();
    const v = createSessionVault(s.store, null, 1000);
    await v.write("k", session);
    await v.write("k", { ...session, accessToken: "court" });
    expect([...s.m.keys()].filter((k) => k !== "k.n")).toHaveLength(1); // un seul morceau, aucun résiduel
    expect(s.m.size).toBe(2);
    expect((await v.read("k"))?.accessToken).toBe("court");
  });
  it("données altérées ou incomplètes : null, jamais d'exception ni de jeton dans l'erreur", async () => {
    const s = memory({ "k.n": "g1.2", "k.g1.0": "{pas du json" });
    expect(await createSessionVault(s.store, null).read("k")).toBeNull();
    const t = memory({ "k.n": "g1.1", "k.g1.0": JSON.stringify({ accessToken: 1 }) });
    expect(await createSessionVault(t.store, null).read("k")).toBeNull();
  });
  it("la déconnexion n'est pas dépassée par une écriture plus ancienne encore en cours", async () => {
    const m = new Map<string, string>();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    let first = true;
    const store: KeyValueStore = {
      get: async (k) => m.get(k) ?? null,
      set: async (k, v) => {
        if (first) {
          first = false;
          await gate; // première écriture suspendue en plein milieu
        }
        m.set(k, v);
      },
      remove: async (k) => void m.delete(k),
    };
    const v = createSessionVault(store, null, 1000);
    const writing = v.write("k", session);
    const loggingOut = v.write("k", null);
    release();
    await Promise.all([writing, loggingOut]);
    expect(await v.read("k")).toBeNull();
    expect([...m.keys()]).toEqual([]);
  });
  it("écriture interrompue : l'ancienne session reste lisible, rien de résiduel", async () => {
    const m = new Map<string, string>();
    let fail = false;
    let sets = 0;
    const store: KeyValueStore = {
      get: async (k) => m.get(k) ?? null,
      set: async (k, v) => {
        if (fail && (sets += 1) === 3) throw new Error("coffre interrompu");
        m.set(k, v);
      },
      remove: async (k) => void m.delete(k),
    };
    const v = createSessionVault(store, null, 1000);
    await v.write("k", session);
    const before = new Map(m);
    fail = true;
    await expect(v.write("k", { ...session, userId: "u2" })).rejects.toThrow();
    expect(await v.read("k")).toEqual(session);
    expect(new Map(m)).toEqual(before);
  });
  it("déconnexion : un échec de suppression est propagé, la session reste lisible tant que non effacée", async () => {
    const m = new Map<string, string>();
    let failRemove = true;
    const store: KeyValueStore = {
      get: async (k) => m.get(k) ?? null,
      set: async (k, val) => void m.set(k, val),
      remove: async (k) => {
        if (failRemove) throw new Error("suppression refusée");
        m.delete(k);
      },
    };
    const v = createSessionVault(store, null, 1000);
    await v.write("k", session);
    await expect(v.write("k", null)).rejects.toThrow(/refusée/);
    expect(await v.read("k")).toEqual(session); // pas de fausse confirmation de déconnexion
    failRemove = false;
    await v.write("k", null);
    expect(await v.read("k")).toBeNull();
  });
  it("migration : une copie héritée non supprimée est retentée à la lecture suivante", async () => {
    const sec = memory();
    const old = memory({ k: JSON.stringify(session) });
    let failRemove = true;
    const legacy: KeyValueStore = {
      ...old.store,
      remove: async (k) => {
        if (failRemove) throw new Error("suppression refusée");
        old.m.delete(k);
      },
    };
    const v = createSessionVault(sec.store, legacy);
    expect(await v.read("k")).toEqual(session);
    expect(old.m.has("k")).toBe(true); // échec de suppression : copie en clair encore présente
    failRemove = false;
    expect(await v.read("k")).toEqual(session);
    expect(old.m.has("k")).toBe(false);
  });
});
