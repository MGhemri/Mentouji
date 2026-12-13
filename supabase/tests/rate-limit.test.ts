import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { type Db, createDb } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
afterAll(async () => {
  await db.drop();
});

const hit = (c: pg.Client, key: string, limit = 5, win = 60) =>
  c
    .query("select * from public.rate_limit_hit($1,$2,$3)", [key, limit, win])
    .then((r) => r.rows[0] as { allowed: boolean; remaining: number; retry_after_seconds: number });

describe("limitation de débit en base", () => {
  it("bloque exactement au-delà de la limite", async () => {
    const out = [];
    for (let i = 0; i < 7; i++) out.push((await hit(db.admin, "k-seq")).allowed);
    expect(out).toEqual([true, true, true, true, true, false, false]);
    expect((await hit(db.admin, "k-seq")).retry_after_seconds).toBeGreaterThan(0);
  });

  it("reste exact sous 300 appels concurrents depuis 20 connexions (plusieurs « instances »)", async () => {
    const clients = await Promise.all(
      Array.from({ length: 20 }, async () => {
        const c = new pg.Client({ connectionString: db.url });
        await c.connect();
        return c;
      }),
    );
    try {
      const res = await Promise.all(
        Array.from({ length: 300 }, (_, i) => hit(clients[i % clients.length]!, "k-conc", 100)),
      );
      expect(res.filter((r) => r.allowed)).toHaveLength(100);
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
  });

  it("fenêtre glissante : pas de rafale double à la frontière de deux fenêtres", async () => {
    // Fenêtre de 4 s : on remplit la limite juste avant la frontière, puis on retente juste après.
    const win = 4;
    const key = "k-slide";
    const msToBoundary = () => win * 1000 - (Date.now() % (win * 1000));
    // Se place dans les ~300 ms qui précèdent une frontière.
    let wait = msToBoundary() - 300;
    if (wait < 0) wait += win * 1000;
    await new Promise((r) => setTimeout(r, wait));
    const before = [];
    for (let i = 0; i < 5; i++) before.push((await hit(db.admin, key, 5, win)).allowed);
    expect(before).toEqual([true, true, true, true, true]);
    await new Promise((r) => setTimeout(r, msToBoundary() + 100));
    // Nouvelle fenêtre fixe : l'ancienne implémentation aurait autorisé 5 appels de plus (rafale de 10).
    const after = [];
    for (let i = 0; i < 5; i++) after.push((await hit(db.admin, key, 5, win)).allowed);
    expect(after.filter(Boolean).length).toBeLessThanOrEqual(1);
    const blocked = await hit(db.admin, key, 5, win);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retry_after_seconds).toBeGreaterThanOrEqual(1);
    expect(blocked.retry_after_seconds).toBeLessThanOrEqual(win);
  }, 20_000);

  it("les requêtes refusées ne sont pas comptées (le blocage ne se prolonge pas de lui-même)", async () => {
    for (let i = 0; i < 3; i++) await hit(db.admin, "k-nocount", 2);
    const n = await db.admin.query(
      "select coalesce(sum(hits),0)::int n from private.rate_limit_counters where key = 'k-nocount'",
    );
    expect(n.rows[0].n).toBe(2);
  });

  it("limite à 1 : un seul appel autorisé, puis refus avec délai d'attente borné", async () => {
    expect((await hit(db.admin, "k-one", 1, 30)).allowed).toBe(true);
    const r = await hit(db.admin, "k-one", 1, 30);
    expect(r.allowed).toBe(false);
    expect(r.retry_after_seconds).toBeLessThanOrEqual(30);
  });

  it("clés indépendantes", async () => {
    await hit(db.admin, "k-a", 1);
    expect((await hit(db.admin, "k-a", 1)).allowed).toBe(false);
    expect((await hit(db.admin, "k-b", 1)).allowed).toBe(true);
  });

  it("refuse les paramètres invalides", async () => {
    await expect(hit(db.admin, "", 1)).rejects.toThrow();
    await expect(hit(db.admin, "k", 0)).rejects.toThrow();
    await expect(hit(db.admin, "x".repeat(301), 1)).rejects.toThrow();
  });

  it("n'est pas appelable par anon ni authenticated (déni de service ciblé), ni lisible", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.admin.query(`set role ${role}`);
      await expect(hit(db.admin, "victime")).rejects.toThrow(/permission denied/);
      await expect(db.admin.query("select * from private.rate_limit_counters")).rejects.toThrow(
        /permission denied/,
      );
      await db.admin.query("reset role");
    }
  });

  it("service_role peut l'appeler", async () => {
    await db.admin.query("set role service_role");
    expect((await hit(db.admin, "k-svc")).allowed).toBe(true);
    await db.admin.query("reset role");
  });
});
