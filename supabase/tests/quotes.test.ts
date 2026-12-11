import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { as, denied, errorOf, extraClient, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Devis professionnel versionné : demande, offre, version courante, expiration, acceptation atomique et idempotente. Données fictives. */
let db: Db;
let w: World;
let sku: string;
let sku2: string;
let skuB2c: string;
let addr: string;
let quote: string;
const pool: pg.Client[] = [];
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, unknown>>(sql, params), opts);
const lines = () => JSON.stringify([{ sku_id: sku, qty: 100 }]);
const prices = (cents: number) => JSON.stringify({ [sku]: cents });
const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
const stock = async () =>
  Number(
    (await db.admin.query("select sum(quantity_on_hand) n from stock_lots where sku_id=$1", [sku]))
      .rows[0].n,
  );

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  pool.push(await extraClient(db), await extraClient(db));
  const cat = (
    await act(w.u.admin, "select category_upsert('c',null,'C','ف',true,'t') id", [], adm)
  )[0]!.id as string;
  const mk = async (code: string, aud: string) => {
    const p = (
      await act(w.u.sellerA, "select product_create($1,$2,$3,null,null,null,null) id", [
        w.s.a1,
        cat,
        `P ${code}`,
      ])
    )[0]!.id as string;
    const s = (
      await act(w.u.sellerA, "select sku_upsert($1,$2,'u',100,100000,$3) id", [p, code, aud])
    )[0]!.id as string;
    await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [p]);
    await act(w.u.admin, "select product_set_status($1,'active','ok')", [p], adm);
    return s;
  };
  sku = await mk("B2B-1", "b2b");
  sku2 = await mk("B2B-2", "b2b");
  skuB2c = await mk("B2C-1", "b2c");
  await act(w.u.sellerA, "select stock_adjust($1,'L',1000,null,'réception')", [sku]);
  await act(w.u.sellerA, "select stock_adjust($1,'L',1000,null,'réception')", [sku2]);
  const v = (
    await act(
      w.u.admin,
      "select config_create_draft('stock.reservation','global',null,0,'2026-01-01',null,'{\"ttl_seconds\":600}','t') v",
      [],
      adm,
    )
  )[0]!.v;
  await act(
    w.u.admin,
    "select config_set_status('stock.reservation',$1,'validated','t')",
    [v],
    adm,
  );
  await act(w.u.admin2, "select config_set_status('stock.reservation',$1,'active','t')", [v], adm);
  addr = (
    await act(
      w.u.bizX,
      "select address_upsert('Dépôt','Société Fictive','1 zone fictive','Alger','Alger') id",
    )
  )[0]!.id as string;
});
afterAll(async () => {
  await Promise.all(pool.map((c) => c.end()));
  await db.drop();
});

describe("demande de devis", () => {
  it("désactivé par défaut (drapeau), puis réservé à l'organisation professionnelle, à une boutique active et à des offres B2B", async () => {
    expect(
      await errorOf(
        act(w.u.bizX, "select quote_request($1,$2,$3::jsonb)", [w.orgX, w.s.a1, lines()]),
      ),
    ).toMatch(/non activés/);
    await act(
      w.u.admin,
      "select set_feature_flag('business.quotes', true, null, null, 'pilote de test')",
      [],
      adm,
    );
    expect(
      await denied(
        act(w.u.bizY, "select quote_request($1,$2,$3::jsonb)", [w.orgX, w.s.a1, lines()]),
      ),
    ).toBe(true);
    expect(
      await denied(
        act(w.u.buyer1, "select quote_request($1,$2,$3::jsonb)", [w.orgX, w.s.a1, lines()]),
      ),
    ).toBe(true);
    expect(
      await errorOf(
        act(w.u.bizX, "select quote_request($1,$2,$3::jsonb)", [
          w.orgX,
          w.s.a1,
          JSON.stringify([{ sku_id: skuB2c, qty: 5 }]),
        ]),
      ),
    ).toMatch(/invalide/);
    expect(
      await errorOf(
        act(w.u.bizX, "select quote_request($1,$2,$3::jsonb)", [
          w.orgX,
          w.s.a1,
          JSON.stringify([{ sku_id: sku, qty: 0 }]),
        ]),
      ),
    ).toMatch(/invalide/);
    quote = (
      await act(w.u.bizX, "select quote_request($1,$2,$3::jsonb) id", [w.orgX, w.s.a1, lines()])
    )[0]!.id as string;
  });
  it("visibilité : l'organisation demandeuse et la boutique seulement", async () => {
    const see = (u: string | null) =>
      as(db, u, (q) => q("select id from quotes where id=$1", [quote]).catch(() => []));
    expect(await see(w.u.bizX)).toHaveLength(1);
    expect(await see(w.u.sellerA)).toHaveLength(1);
    expect(await see(w.u.bizY)).toHaveLength(0);
    expect(await see(w.u.sellerB)).toHaveLength(0);
    expect(await see(w.u.buyer1)).toHaveLength(0);
    expect(await see(null)).toHaveLength(0);
  });
});

describe("offre versionnée et acceptation", () => {
  it("seul le vendeur de la boutique répond ; prix valides ; chaque envoi crée une version immuable", async () => {
    expect(
      await denied(
        act(w.u.sellerB, "select quote_send($1,$2::jsonb,$3)", [quote, prices(85000), inDays(7)]),
      ),
    ).toBe(true);
    expect(
      await denied(
        act(w.u.bizX, "select quote_send($1,$2::jsonb,$3)", [quote, prices(85000), inDays(7)]),
      ),
    ).toBe(true);
    expect(
      await errorOf(act(w.u.sellerA, "select quote_send($1,'{}'::jsonb,$2)", [quote, inDays(7)])),
    ).toMatch(/Prix/);
    expect(
      await errorOf(
        act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3)", [quote, prices(85000), inDays(-1)]),
      ),
    ).toMatch(/dépassée/);
    expect(
      (
        await act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3) v", [
          quote,
          prices(90000),
          inDays(7),
        ])
      )[0]!.v,
    ).toBe(1);
    expect(
      (
        await act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3) v", [
          quote,
          prices(85000),
          inDays(7),
        ])
      )[0]!.v,
    ).toBe(2);
    expect(await denied(db.admin.query("update quote_versions set total_cents=1"))).toBe(true);
  });
  it("une version périmée, un autre acheteur ou une adresse étrangère sont refusés", async () => {
    expect(
      await errorOf(act(w.u.bizX, "select quote_accept($1,1,$2,'cle-devis-1')", [quote, addr])),
    ).toMatch(/périmée/);
    expect(
      await denied(act(w.u.bizY, "select quote_accept($1,2,$2,'cle-devis-2')", [quote, addr])),
    ).toBe(true);
    const other = (
      await act(
        w.u.buyer2,
        "select address_upsert('X','Autre Fictif','1 rue Fictive','Oran','Oran') id",
      )
    )[0]!.id as string;
    expect(
      await errorOf(act(w.u.bizX, "select quote_accept($1,2,$2,'cle-devis-3')", [quote, other])),
    ).toMatch(/Adresse/);
  });
  it("acceptation : commande au prix négocié, stock consommé, idempotente, jamais deux fois", async () => {
    const before = await stock();
    const r = (
      await act(w.u.bizX, "select quote_accept($1,2,$2,'cle-devis-ok') r", [quote, addr])
    )[0]!.r as { order_id: string };
    const o = (
      await db.admin.query("select total_cents, status from orders where id=$1", [r.order_id])
    ).rows[0];
    expect(o).toMatchObject({ total_cents: "8500000", status: "paid_simulated" });
    expect(await stock()).toBe(before - 100);
    const again = (
      await act(w.u.bizX, "select quote_accept($1,2,$2,'cle-devis-ok') r", [quote, addr])
    )[0]!.r as { order_id: string };
    expect(again.order_id).toBe(r.order_id);
    expect(await stock()).toBe(before - 100);
    expect(
      await errorOf(act(w.u.bizX, "select quote_accept($1,2,$2,'cle-devis-autre')", [quote, addr])),
    ).toMatch(/clos/);
  });
  it("un devis expiré ne peut pas être accepté ; un refus clôt le devis", async () => {
    const q2 = (
      await act(w.u.bizX, "select quote_request($1,$2,$3::jsonb) id", [w.orgX, w.s.a1, lines()])
    )[0]!.id as string;
    await act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3)", [
      q2,
      prices(85000),
      new Date(Date.now() + 1000).toISOString(),
    ]);
    await new Promise((r) => setTimeout(r, 1300));
    expect(
      await errorOf(act(w.u.bizX, "select quote_accept($1,1,$2,'cle-devis-exp')", [q2, addr])),
    ).toMatch(/expiré/);
    await act(w.u.bizX, "select quote_decline($1)", [q2]);
    expect(
      await errorOf(
        act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3)", [q2, prices(85000), inDays(3)]),
      ),
    ).toMatch(/clos/);
  });
  it("deux acceptations simultanées du même devis : une seule commande", async () => {
    const q3 = (
      await act(w.u.bizX, "select quote_request($1,$2,$3::jsonb) id", [w.orgX, w.s.a1, lines()])
    )[0]!.id as string;
    await act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3)", [q3, prices(85000), inDays(3)]);
    const tx = async (c: pg.Client, key: string) => {
      await c.query("begin");
      try {
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: w.u.bizX, role: "authenticated", aal: "aal1" }),
        ]);
        await c.query("select quote_accept($1,1,$2,$3)", [q3, addr, key]);
        await c.query("commit");
        return "ok";
      } catch (e) {
        await c.query("rollback");
        return (e as Error).message;
      }
    };
    const res = await Promise.all([tx(pool[0]!, "cle-conc-a"), tx(pool[1]!, "cle-conc-b")]);
    expect(res.filter((r) => r === "ok")).toHaveLength(1);
    expect(
      Number(
        (await db.admin.query("select count(*) n from orders where store_id=$1", [w.s.a1])).rows[0]
          .n,
      ),
    ).toBe(2);
  });

  it("devis multi-lignes : total calculé par la base, prix manquant refusé, commande à deux lignes au prix négocié", async () => {
    const two = JSON.stringify([
      { sku_id: sku, qty: 10 },
      { sku_id: sku2, qty: 5 },
    ]);
    const q = (
      await act(w.u.bizX, "select quote_request($1,$2,$3::jsonb) id", [w.orgX, w.s.a1, two])
    )[0]!.id as string;
    const onlyOne = JSON.stringify({ [sku]: 90000 });
    expect(
      await errorOf(
        act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3)", [q, onlyOne, inDays(3)]),
      ),
    ).toMatch(/Prix manquant/);
    const both = JSON.stringify({ [sku]: 90000, [sku2]: 70000 });
    await act(w.u.sellerA, "select quote_send($1,$2::jsonb,$3)", [q, both, inDays(3)]);
    expect(
      (
        await db.admin.query("select total_cents::text t from quote_versions where quote_id=$1", [
          q,
        ])
      ).rows[0].t,
    ).toBe(String(10 * 90000 + 5 * 70000));
    const before = [await stock()];
    await act(w.u.bizX, "select quote_accept($1,1,$2,'cle-multi')", [q, addr]);
    const items = await db.admin.query(
      "select sku_id, quantity, unit_price_cents::text p from order_items where order_id=(select order_id from quotes where id=$1) order by quantity",
      [q],
    );
    expect(items.rows).toEqual([
      { sku_id: sku2, quantity: 5, p: "70000" },
      { sku_id: sku, quantity: 10, p: "90000" },
    ]);
    expect(await stock()).toBe(before[0]! - 10);
  });
});
