import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Règles B2B natives : MOQ, conditionnement, prix dégressifs par paliers, visibilité réservée aux professionnels. Données fictives. */
let db: Db;
let w: World;
let sku: string;
let product: string;
let bizAddr: string;
let indAddr: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);
const TIERS = JSON.stringify([
  { min: 12, max: 23, price_cents: 90000 },
  { min: 24, max: null, price_cents: 80000 },
]);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (
    await act(w.u.admin, "select category_upsert('c',null,'C','ف',true,'t') id", [], adm)
  )[0]!.id!;
  product = (
    await act(w.u.sellerA, "select product_create($1,$2,'Huile',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id!;
  sku = (
    await act(w.u.sellerA, "select sku_upsert($1,'HUILE-5L','bidon',5000,100000,'both') id", [
      product,
    ])
  )[0]!.id!;
});
afterAll(async () => db.drop());

describe("définition des règles par le vendeur", () => {
  it("MOQ/conditionnement cohérents ; paliers sans trou, sans chevauchement, prix positifs", async () => {
    const set = (u: string, moq: number, pack: number, tiers: string) =>
      act(u, "select sku_set_rules($1,$2,$3,$4::jsonb)", [sku, moq, pack, tiers]);
    expect(await errorOf(set(w.u.sellerA, 10, 12, "[]"))).toMatch(/multiple/);
    expect(
      await errorOf(
        set(
          w.u.sellerA,
          12,
          12,
          JSON.stringify([
            { min: 12, max: 23, price_cents: 1 },
            { min: 25, max: null, price_cents: 1 },
          ]),
        ),
      ),
    ).toMatch(/trou/);
    expect(
      await errorOf(
        set(
          w.u.sellerA,
          12,
          12,
          JSON.stringify([
            { min: 12, max: 30, price_cents: 1 },
            { min: 24, max: null, price_cents: 1 },
          ]),
        ),
      ),
    ).toMatch(/trou|chevauchement/);
    expect(
      await errorOf(
        set(
          w.u.sellerA,
          12,
          12,
          JSON.stringify([
            { min: 12, max: null, price_cents: 1 },
            { min: 24, max: null, price_cents: 1 },
          ]),
        ),
      ),
    ).toMatch(/sans plafond/);
    expect(
      await errorOf(
        set(w.u.sellerA, 12, 12, JSON.stringify([{ min: 12, max: 23, price_cents: 0 }])),
      ),
    ).toMatch(/invalide/);
    expect(await denied(set(w.u.sellerB, 12, 12, TIERS))).toBe(true);
    await set(w.u.sellerA, 12, 12, TIERS);
    expect(
      (await db.admin.query("select count(*) n from sku_price_tiers where sku_id=$1", [sku]))
        .rows[0].n,
    ).toBe("2");
  });
  it("après modération (produit actif), les règles ne sont plus modifiables", async () => {
    await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [product]);
    await act(w.u.admin, "select product_set_status($1,'active','ok')", [product], adm);
    expect(
      await errorOf(act(w.u.sellerA, "select sku_set_rules($1,1,1,'[]'::jsonb)", [sku])),
    ).toMatch(/non modifiable/);
    await act(w.u.sellerA, "select stock_adjust($1,'L',500,null,'réception')", [sku]);
    const v = (
      await act(
        w.u.admin,
        "select config_create_draft('stock.reservation','global',null,0,'2026-01-01',null,'{\"ttl_seconds\":600}','t') v",
        [],
        adm,
      )
    )[0]!.v!;
    await act(
      w.u.admin,
      "select config_set_status('stock.reservation',$1,'validated','t')",
      [v],
      adm,
    );
    await act(
      w.u.admin2,
      "select config_set_status('stock.reservation',$1,'active','t')",
      [v],
      adm,
    );
    bizAddr = (
      await act(
        w.u.bizX,
        "select address_upsert('Dépôt','Société Fictive','1 zone fictive','Alger','Alger') id",
      )
    )[0]!.id!;
    indAddr = (
      await act(
        w.u.buyer1,
        "select address_upsert('Maison','Particulier Fictif','1 rue Fictive','Alger','Alger') id",
      )
    )[0]!.id!;
  });
});

describe("application côté acheteur", () => {
  it("le particulier garde le prix de base et ignore le MOQ ; le professionnel doit le respecter", async () => {
    await act(w.u.buyer1, "select cart_set_item($1,1)", [sku]);
    expect(await errorOf(act(w.u.bizX, "select cart_set_item($1,5)", [sku]))).toMatch(/MOQ/);
    expect(await errorOf(act(w.u.bizX, "select cart_set_item($1,13)", [sku]))).toMatch(
      /conditionnement/,
    );
    await act(w.u.bizX, "select cart_set_item($1,12)", [sku]);
  });
  it("le prix suit le palier à la validation : 12 -> 900,00 DA l'unité, 24 -> 800,00 DA ; le particulier paie 1000,00 DA", async () => {
    const total = async (u: string, addr: string, qty: number, key: string) => {
      await act(u, "select cart_set_item($1,$2)", [sku, qty]);
      const ids = (
        await as(
          db,
          u,
          (q) =>
            q<{ r: { order_ids: string[] } }>("select checkout_simulated($1,$2) r", [addr, key]),
          { commit: true },
        )
      )[0]!.r.order_ids;
      return (
        await db.admin.query(
          "select total_cents, (select unit_price_cents from order_items where order_id=o.id) u from orders o where id=$1",
          [ids[0]],
        )
      ).rows[0];
    };
    expect(await total(w.u.bizX, bizAddr, 12, "cle-biz-12")).toMatchObject({
      total_cents: "1080000",
      u: "90000",
    });
    expect(await total(w.u.bizX, bizAddr, 24, "cle-biz-24")).toMatchObject({
      total_cents: "1920000",
      u: "80000",
    });
    expect(await total(w.u.buyer1, indAddr, 2, "cle-ind-2")).toMatchObject({
      total_cents: "200000",
      u: "100000",
    });
  });
  it("les paliers négociés ne sont visibles que des professionnels et de la boutique", async () => {
    const see = (u: string | null) =>
      as(db, u, (q) => q("select min_qty from sku_price_tiers").catch(() => []));
    expect(await see(w.u.bizX)).toHaveLength(2);
    expect(await see(w.u.sellerA)).toHaveLength(2);
    expect(await see(w.u.buyer1)).toHaveLength(0);
    expect(await see(w.u.sellerB)).toHaveLength(0);
    expect(await see(null)).toHaveLength(0);
  });
});
