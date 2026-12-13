import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { as, createDb, extraClient, mkUser, type Db } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/**
 * Charge d'écriture et de lecture métier sur la base locale isolée (aucune donnée réelle) : 24 acheteurs concurrents,
 * 20 validations de panier chacun. Vérifie l'absence d'erreur inattendue, la CONSERVATION du stock (aucune survente,
 * aucune perte) et la latence p95. Ce n'est PAS un test de capacité de production : le matériel cible reste à qualifier.
 */
let db: Db;
let w: World;
let sku: string;
const BUYERS = 24;
const ROUNDS = 20;
const STOCK = BUYERS * ROUNDS - 40; // volontairement inférieur à la demande : 40 demandes doivent échouer proprement
const pool: pg.Client[] = [];
const buyers: string[] = [];
const addresses: string[] = [];
const adm = { commit: true, aal: "aal2" } as const;
const one = async <T>(p: Promise<T[]>) => (await p)[0]!;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
    as(db, u, (q) => q<{ id: string; v: number }>(sql, params), opts);
  const cat = (
    await one(act(w.u.admin, "select category_upsert('c',null,'C','ف',true,'t') id", [], adm))
  ).id;
  const p = (
    await one(
      act(w.u.sellerA, "select product_create($1,$2,'Charge',null,null,null,null) id", [
        w.s.a1,
        cat,
      ]),
    )
  ).id;
  sku = (await one(act(w.u.sellerA, "select sku_upsert($1,'LOAD','u',100,1000,'both') id", [p])))
    .id;
  await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [p]);
  await act(w.u.admin, "select product_set_status($1,'active','ok')", [p], adm);
  await act(w.u.sellerA, "select stock_adjust($1,'L',$2,null,'réception') id", [sku, STOCK]);
  const v = (
    await one(
      act(
        w.u.admin,
        "select config_create_draft('stock.reservation','global',null,0,'2026-01-01',null,'{\"ttl_seconds\":600}','t') v",
        [],
        adm,
      ),
    )
  ).v;
  await act(
    w.u.admin,
    "select config_set_status('stock.reservation',$1,'validated','t')",
    [v],
    adm,
  );
  await act(w.u.admin2, "select config_set_status('stock.reservation',$1,'active','t')", [v], adm);
  for (let i = 0; i < BUYERS; i++) {
    pool.push(await extraClient(db));
    const u = await mkUser(db, `charge${i}`);
    buyers.push(u);
    addresses.push(
      (
        await one(
          act(u, "select address_upsert('M','Charge Fictive','1 rue Fictive','Alger','Alger') id"),
        )
      ).id,
    );
  }
});
afterAll(async () => {
  await Promise.all(pool.map((c) => c.end()));
  await db.drop();
});

const run = async (c: pg.Client, user: string, sql: string, params: unknown[]) => {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user, role: "authenticated", aal: "aal1" }),
    ]);
    await c.query(sql, params);
    await c.query("commit");
    return "ok";
  } catch (e) {
    await c.query("rollback");
    return (e as Error).message;
  }
};

describe("charge d'écriture métier", () => {
  it("480 validations concurrentes sur un stock limité : stock conservé, rejets propres, p95 sous 2 s", async () => {
    const latencies: number[] = [];
    const outcomes: string[] = [];
    const t0 = Date.now();
    await Promise.all(
      pool.map(async (c, i) => {
        for (let r = 0; r < ROUNDS; r++) {
          const t = performance.now();
          await run(c, buyers[i]!, "select cart_set_item($1,1)", [sku]);
          outcomes.push(
            await run(c, buyers[i]!, "select checkout_simulated($1,$2)", [
              addresses[i],
              `charge-${i}-${r}`,
            ]),
          );
          latencies.push(performance.now() - t);
        }
      }),
    );
    latencies.sort((a, b) => a - b);
    const p = (q: number) => latencies[Math.floor(latencies.length * q)]!;
    console.log(
      `CHARGE ÉCRITURE validations=${latencies.length} durée=${Date.now() - t0}ms p50=${p(0.5).toFixed(1)}ms p95=${p(0.95).toFixed(1)}ms max=${latencies.at(-1)!.toFixed(1)}ms`,
    );
    const ok = outcomes.filter((o) => o === "ok").length;
    const rejected = outcomes.filter((o) => /insuffisant/.test(o)).length;
    const other = outcomes.filter((o) => o !== "ok" && !/insuffisant/.test(o));
    expect(other).toEqual([]);
    expect(ok).toBe(STOCK);
    expect(rejected).toBe(BUYERS * ROUNDS - STOCK);
    const left = Number(
      (
        await db.admin.query(
          "select coalesce(sum(quantity_on_hand),0) n from stock_lots where sku_id=$1",
          [sku],
        )
      ).rows[0].n,
    );
    const sold = Number(
      (
        await db.admin.query(
          "select coalesce(sum(quantity),0) n from order_items where sku_id=$1",
          [sku],
        )
      ).rows[0].n,
    );
    expect(left).toBe(0);
    expect(sold).toBe(STOCK);
    expect(Number((await db.admin.query("select count(*) n from orders")).rows[0].n)).toBe(STOCK);
    expect(p(0.95)).toBeLessThan(2000);
  });
});
