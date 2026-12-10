import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { type Db, createDb, extraClient } from "./helpers";

let db: Db;
const pool: pg.Client[] = [];
beforeAll(async () => {
  db = await createDb();
  for (let i = 0; i < 8; i++) pool.push(await extraClient(db));
});
afterAll(async () => {
  await Promise.all(pool.map((c) => c.end()));
  await db.drop();
});
const srv = async (c: pg.Client, sql: string, params: unknown[] = []) => {
  await c.query("begin");
  try {
    await c.query("set local role service_role");
    const r = await c.query(sql, params);
    await c.query("commit");
    return r.rows;
  } catch (e) {
    await c.query("rollback");
    throw e;
  }
};

describe("outbox transactionnelle", () => {
  it("dédoublonnage : la même clé ne crée qu'un événement", async () => {
    const a = await srv(pool[0]!, "select outbox_enqueue('notify.test','{\"n\":1}','k1') id");
    const b = await srv(pool[1]!, "select outbox_enqueue('notify.test','{\"n\":1}','k1') id");
    expect(a[0].id).toBe(b[0].id);
  });
  it("8 travailleurs simultanés : chaque événement n'est pris que par un seul", async () => {
    for (let i = 0; i < 40; i++)
      await srv(pool[0]!, "select outbox_enqueue('notify.load',$1::jsonb,$2)", [
        JSON.stringify({ i }),
        `load-${i}`,
      ]);
    const claims = await Promise.all(
      pool.map((c) => srv(c, "select id from outbox_claim('notify.load', 10, 60)")),
    );
    const ids = claims.flat().map((r) => r.id as string);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(40);
  });
  it("échec : nouvel essai différé puis dead-letter après max_attempts ; succès : terminé", async () => {
    const id = (await srv(pool[0]!, "select outbox_enqueue('notify.fail','{}','fail-1') id"))[0].id;
    await db.admin.query("update outbox_events set max_attempts = 2 where id = $1", [id]);
    for (let n = 1; n <= 2; n++) {
      await db.admin.query("update outbox_events set next_attempt_at = now() where id = $1", [id]);
      const got = await srv(pool[0]!, "select id from outbox_claim('notify.fail', 5, 60)");
      expect(got).toHaveLength(1);
      await srv(pool[0]!, "select outbox_fail($1, 'panne simulée')", [id]);
    }
    const row = (
      await db.admin.query("select status, attempts, last_error from outbox_events where id = $1", [
        id,
      ])
    ).rows[0];
    expect(row).toEqual({ status: "dead", attempts: 2, last_error: "panne simulée" });
    const ok = (await srv(pool[0]!, "select outbox_enqueue('notify.ok','{}','ok-1') id"))[0].id;
    await srv(pool[0]!, "select id from outbox_claim('notify.ok', 5, 60)");
    await srv(pool[0]!, "select outbox_complete($1)", [ok]);
    expect(
      (await db.admin.query("select status from outbox_events where id = $1", [ok])).rows[0].status,
    ).toBe("done");
  });
  it("bail expiré : un travailleur planté ne bloque pas l'événement", async () => {
    const id = (await srv(pool[0]!, "select outbox_enqueue('notify.lease','{}','lease-1') id"))[0]
      .id;
    await srv(pool[1]!, "select id from outbox_claim('notify.lease', 5, 60)");
    expect(await srv(pool[2]!, "select id from outbox_claim('notify.lease', 5, 60)")).toHaveLength(
      0,
    );
    await db.admin.query(
      "update outbox_events set locked_until = now() - interval '1 second' where id = $1",
      [id],
    );
    expect(await srv(pool[2]!, "select id from outbox_claim('notify.lease', 5, 60)")).toHaveLength(
      1,
    );
  });
  it("aucun accès pour anonymes et utilisateurs authentifiés", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.admin.query("begin");
      await db.admin.query(`set local role ${role}`);
      await expect(db.admin.query("select * from outbox_events")).rejects.toThrow();
      await db.admin.query("rollback");
      await db.admin.query("begin");
      await db.admin.query(`set local role ${role}`);
      await expect(db.admin.query("select outbox_enqueue('a.b','{}')")).rejects.toThrow();
      await db.admin.query("rollback");
    }
  });
});
