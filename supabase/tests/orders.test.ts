import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { as, denied, errorOf, extraClient, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Panier mono-boutique (D-V5), checkout simulé idempotent, dernier article sous concurrence, suivi de commande. Données fictives. */
let db: Db;
let w: World;
let skuA: string;
let skuLast: string;
let skuB: string;
let addr: string;
let orderId: string;
const pool: pg.Client[] = [];
const rivals: string[] = [];
const adm = { commit: true, aal: "aal2" } as const;
const one = async <T>(p: Promise<T[]>) => (await p)[0]!;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, unknown> & { id: string }>(sql, params), opts);
const stockOf = async (sku: string) =>
  Number(
    (
      await db.admin.query(
        "select coalesce(sum(quantity_on_hand),0) n from stock_lots where sku_id=$1",
        [sku],
      )
    ).rows[0].n,
  );

const publish = async (seller: string, store: string, cat: string, name: string, code: string) => {
  const p = (
    await one(
      act(seller, "select product_create($1,$2,$3,null,null,null,null) id", [store, cat, name]),
    )
  ).id;
  const s = (
    await one(act(seller, "select sku_upsert($1,$2,'unité',100,150000,'both') id", [p, code]))
  ).id;
  await act(seller, "select product_set_status($1,'submitted',null)", [p]);
  await act(w.u.admin, "select product_set_status($1,'active','conforme')", [p], adm);
  return s;
};
const addStock = (seller: string, sku: string, qty: number) =>
  act(seller, "select stock_adjust($1,'L1',$2,null,'réception') id", [sku, qty]);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  for (let i = 0; i < 12; i++) {
    pool.push(await extraClient(db));
    rivals.push(await mkUser(db, `rival${i}`));
  }
  const cat = (
    await one(act(w.u.admin, "select category_upsert('cat',null,'C','ف',true,'t') id", [], adm))
  ).id;
  skuA = await publish(w.u.sellerA, w.s.a1, cat, "Produit A", "A1");
  skuLast = await publish(w.u.sellerA, w.s.a1, cat, "Dernier", "LAST");
  skuB = await publish(w.u.sellerB, w.s.b1, cat, "Produit B", "B1");
  await addStock(w.u.sellerA, skuA, 10);
  await addStock(w.u.sellerA, skuLast, 1);
  await addStock(w.u.sellerB, skuB, 5);
  const v = (
    await one(
      act(
        w.u.admin,
        "select config_create_draft('stock.reservation','global',null,0,'2026-01-01',null,'{\"ttl_seconds\":600}','test') id",
        [],
        adm,
      ),
    )
  ).id;
  void v;
  const ver = (
    await db.admin.query(
      "select version from config_rule_versions where rule_key='stock.reservation' limit 1",
    )
  ).rows[0].version;
  await act(
    w.u.admin,
    "select config_set_status('stock.reservation',$1,'validated','t')",
    [ver],
    adm,
  );
  await act(
    w.u.admin2,
    "select config_set_status('stock.reservation',$1,'active','t')",
    [ver],
    adm,
  );
  addr = (
    await one(
      act(
        w.u.buyer1,
        "select address_upsert('Maison','Test Acheteur','1 rue Fictive','Alger','Alger') id",
      ),
    )
  ).id;
});
afterAll(async () => {
  await Promise.all(pool.map((c) => c.end()));
  await db.drop();
});

describe("panier et checkout simulé", () => {
  it("panier mono-boutique : un article d'une autre boutique est refusé", async () => {
    await act(w.u.buyer1, "select cart_set_item($1,2)", [skuA]);
    expect(await errorOf(act(w.u.buyer1, "select cart_set_item($1,1)", [skuB]))).toMatch(
      /mono-boutique/,
    );
    expect(await errorOf(act(w.u.buyer1, "select cart_set_item($1,1000)", [skuA]))).toMatch(
      /Quantité/,
    );
  });
  it("checkout : commande, total figé, stock consommé, panier vidé, historique", async () => {
    const before = await stockOf(skuA);
    const r = await one(
      as(
        db,
        w.u.buyer1,
        (q) =>
          q<{ r: { order_ids: string[] } }>("select checkout_simulated($1,'cle-checkout-1') r", [
            addr,
          ]),
        { commit: true },
      ),
    );
    const ids = (r as unknown as { r: { order_ids: string[] } }).r.order_ids;
    expect(ids).toHaveLength(1);
    orderId = ids[0]!;
    const o = (
      await db.admin.query("select total_cents, status, payment_mode from orders where id=$1", [
        orderId,
      ])
    ).rows[0];
    expect(o).toMatchObject({
      total_cents: "300000",
      status: "paid_simulated",
      payment_mode: "simulated",
    });
    expect(await stockOf(skuA)).toBe(before - 2);
    expect(Number((await db.admin.query("select count(*) n from cart_items")).rows[0].n)).toBe(0);
    expect(
      Number(
        (await db.admin.query("select count(*) n from order_events where order_id=$1", [orderId]))
          .rows[0].n,
      ),
    ).toBe(1);
  });
  it("rejeu avec la même clé : mêmes commandes, aucune seconde consommation ; autre adresse avec la même clé : refusé", async () => {
    const before = await stockOf(skuA);
    await act(w.u.buyer1, "select cart_set_item($1,1)", [skuA]);
    const r = await one(
      as(
        db,
        w.u.buyer1,
        (q) =>
          q<{ r: { order_ids: string[] } }>("select checkout_simulated($1,'cle-checkout-1') r", [
            addr,
          ]),
        { commit: true },
      ),
    );
    expect((r as unknown as { r: { order_ids: string[] } }).r.order_ids).toEqual([orderId]);
    expect(await stockOf(skuA)).toBe(before);
    const addr2 = (
      await one(
        act(w.u.buyer1, "select address_upsert('Bureau','Test','2 rue Fictive','Oran','Oran') id"),
      )
    ).id;
    expect(
      await errorOf(act(w.u.buyer1, "select checkout_simulated($1,'cle-checkout-1')", [addr2])),
    ).toMatch(/réutilisée/);
    await act(w.u.buyer1, "select cart_set_item($1,0)", [skuA]);
    expect(
      await errorOf(act(w.u.buyer1, "select checkout_simulated($1,'cle-checkout-vide')", [addr])),
    ).toMatch(/Panier vide/);
  });
  it("dernier article : 12 acheteurs simultanés, une seule commande aboutit, jamais de stock négatif", async () => {
    const ownAddr: string[] = [];
    for (const u of rivals) {
      ownAddr.push(
        (
          await one(
            act(u, "select address_upsert('M','Rival Test','1 rue Fictive','Alger','Alger') id"),
          )
        ).id,
      );
      await act(u, "select cart_set_item($1,1)", [skuLast]);
    }
    const tx = async (c: pg.Client, user: string, a: string) => {
      await c.query("begin");
      try {
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: user, role: "authenticated", aal: "aal1" }),
        ]);
        await c.query("select checkout_simulated($1,$2)", [a, `cle-${user}`]);
        await c.query("commit");
        return "ok";
      } catch (e) {
        await c.query("rollback");
        return (e as Error).message;
      }
    };
    const res = await Promise.all(pool.map((c, i) => tx(c, rivals[i]!, ownAddr[i]!)));
    expect(res.filter((r) => r === "ok")).toHaveLength(1);
    expect(res.filter((r) => /insuffisant/.test(r))).toHaveLength(11);
    expect(await stockOf(skuLast)).toBe(0);
    expect(
      Number(
        (
          await db.admin.query(
            "select count(*) n from orders o join order_items i on i.order_id=o.id where i.sku_id=$1",
            [skuLast],
          )
        ).rows[0].n,
      ),
    ).toBe(1);
  });
});

describe("isolation et suivi", () => {
  it("adresses et commandes : invisibles aux autres acheteurs et à l'autre vendeur, visibles à la boutique concernée", async () => {
    expect(await as(db, w.u.buyer2, (q) => q("select id from buyer_addresses"))).toHaveLength(0);
    expect(await as(db, w.u.buyer2, (q) => q("select id from orders"))).toHaveLength(0);
    expect(
      await as(db, w.u.sellerB, (q) => q("select id from orders where id=$1", [orderId])),
    ).toHaveLength(0);
    expect(
      await as(db, w.u.sellerA, (q) => q("select id from orders where id=$1", [orderId])),
    ).toHaveLength(1);
    expect(await as(db, null, (q) => q("select id from orders").catch(() => []))).toHaveLength(0);
  });
  it("le vendeur fait avancer la commande pas à pas ; sauts, retours et acheteur refusés", async () => {
    expect(
      await denied(act(w.u.buyer1, "select order_set_status($1,'preparing',null)", [orderId])),
    ).toBe(true);
    expect(
      await denied(act(w.u.sellerB, "select order_set_status($1,'preparing',null)", [orderId])),
    ).toBe(true);
    expect(
      await errorOf(act(w.u.sellerA, "select order_set_status($1,'shipped',null)", [orderId])),
    ).toMatch(/interdite/);
    for (const s of ["preparing", "shipped", "delivered"])
      await act(w.u.sellerA, "select order_set_status($1,$2,'suivi')", [orderId, s]);
    expect(
      await errorOf(act(w.u.sellerA, "select order_set_status($1,'preparing',null)", [orderId])),
    ).toMatch(/interdite/);
    const ev = await as(db, w.u.buyer1, (q) =>
      q("select status from order_events where order_id=$1 order by id", [orderId]),
    );
    expect(ev.map((e) => (e as { status: string }).status)).toEqual([
      "paid_simulated",
      "preparing",
      "shipped",
      "delivered",
    ]);
  });
  it("l'historique est immuable et l'anonyme ne peut rien appeler", async () => {
    expect(await denied(db.admin.query("update order_events set reason='x'"))).toBe(true);
    expect(await denied(as(db, null, (q) => q("select cart_set_item($1,1)", [skuA])))).toBe(true);
    expect(
      await denied(as(db, null, (q) => q("select checkout_simulated($1,'cle-anonyme-1')", [addr]))),
    ).toBe(true);
  });
});
