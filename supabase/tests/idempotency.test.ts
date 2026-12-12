import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { type Db, createDb, denied, extraClient, mkUser } from "./helpers";

let db: Db;
let u1: string;
let u2: string;
const pool: pg.Client[] = [];
beforeAll(async () => {
  db = await createDb();
  u1 = await mkUser(db, "idem1");
  u2 = await mkUser(db, "idem2");
  for (let i = 0; i < 12; i++) pool.push(await extraClient(db));
});
afterAll(async () => {
  await Promise.all(pool.map((c) => c.end()));
  await db.drop();
});

/** Une requête complète : claim -> opération (compteur) -> complete, dans une transaction. */
const request = async (c: pg.Client, user: string, key: string, fp: string, fail = false) => {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user, role: "authenticated", aal: "aal1" }),
    ]);
    const claim = (await c.query("select public.idem_claim('order.create', $1, $2) c", [key, fp]))
      .rows[0].c;
    if (claim.state === "new") {
      await c.query("reset role");
      await c.query("insert into effects (n) values (1)");
      await c.query("set local role authenticated");
      if (fail) throw new Error("échec simulé");
      await c.query("select public.idem_complete('order.create', $1, $2::jsonb)", [
        key,
        JSON.stringify({ ok: true }),
      ]);
    }
    await c.query("commit");
    return claim.state as string;
  } catch (e) {
    await c.query("rollback");
    return "error:" + (e as Error).message;
  }
};
const effects = async () =>
  Number((await db.admin.query("select count(*) n from effects")).rows[0].n);

describe("idempotence (clé liée à l'acteur et à l'empreinte)", () => {
  it("12 requêtes simultanées avec la même clé : un seul effet, les autres rejouent", async () => {
    await db.admin.query("create table effects (n int)");
    const res = await Promise.all(
      pool.map((c) => request(c, u1, "key-concurrent-1", "fp-aaaaaaaa")),
    );
    expect(res.filter((r) => r === "new")).toHaveLength(1);
    expect(res.filter((r) => r === "replay")).toHaveLength(11);
    expect(await effects()).toBe(1);
  });
  it("même clé, empreinte différente : refusée ; aucun effet supplémentaire", async () => {
    const r = await request(pool[0]!, u1, "key-concurrent-1", "fp-bbbbbbbb");
    expect(r).toMatch(/réutilisée/);
    expect(await effects()).toBe(1);
  });
  it("la clé est liée à l'acteur : un autre utilisateur obtient sa propre exécution", async () => {
    expect(await request(pool[0]!, u2, "key-concurrent-1", "fp-aaaaaaaa")).toBe("new");
    expect(await effects()).toBe(2);
  });
  it("échec en cours d'opération : tout est annulé, la clé reste réutilisable", async () => {
    expect(await request(pool[0]!, u1, "key-fail-0001", "fp-cccccccc", true)).toMatch(/^error/);
    expect(await effects()).toBe(2);
    expect(await request(pool[0]!, u1, "key-fail-0001", "fp-cccccccc")).toBe("new");
    expect(await effects()).toBe(3);
  });
  it("une clé expirée est rejouable ; anonymes et utilisateurs ne purgent ni ne lisent la table", async () => {
    await db.admin.query(
      "update idempotency_keys set expires_at = now() - interval '1 minute' where idem_key = 'key-fail-0001'",
    );
    expect(await request(pool[0]!, u1, "key-fail-0001", "fp-cccccccc")).toBe("new");
    expect(
      await denied(
        db.admin.query("set role anon; select public.idem_claim('a.b','12345678','12345678')"),
      ),
    ).toBe(true);
    await db.admin.query("reset role");
    await db.admin.query("begin; set local role authenticated");
    await expect(db.admin.query("select * from idempotency_keys")).rejects.toThrow();
    await db.admin.query("rollback");
    await db.admin.query("begin; set local role authenticated");
    await expect(db.admin.query("select public.idem_purge_expired()")).rejects.toThrow();
    await db.admin.query("rollback");
  });
});
