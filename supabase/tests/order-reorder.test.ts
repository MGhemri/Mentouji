import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Réapprovisionnement : une commande passée est remise au panier selon les règles ACTUELLES. Données fictives. */
let db: Db;
let w: World;
let sku: string;
let sku2: string;
let product2: string;
let order: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, unknown>>(sql, params), opts);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (
    await act(w.u.admin, "select category_upsert('cat',null,'C','ف',true,'t') id", [], adm)
  )[0]!.id as string;
  const mk = async (name: string, code: string) => {
    const product = (
      await act(w.u.sellerA, "select product_create($1,$2,$3,null,null,null,null) id", [
        w.s.a1,
        cat,
        name,
      ])
    )[0]!.id as string;
    const s = (
      await act(w.u.sellerA, "select sku_upsert($1,$2,'unité',100,1000,'both') id", [product, code])
    )[0]!.id as string;
    await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [product]);
    await act(w.u.admin, "select product_set_status($1,'active','conforme')", [product], adm);
    await act(w.u.sellerA, "select stock_adjust($1,'L1',100,null,'réception') id", [s]);
    return { product, s };
  };
  sku = (await mk("Produit A", "A1")).s;
  const second = await mk("Produit B", "B1");
  sku2 = second.s;
  product2 = second.product;
  await act(w.u.sellerA, "select store_payment_method_set($1,'cod',true)", [w.s.a1]);
  const v = (
    await act(
      w.u.admin,
      "select config_create_draft('stock.reservation','global',null,0,'2026-01-01',null,'{\"ttl_seconds\":600}','test') v",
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
  const addr = (
    await act(w.u.buyer1, "select address_upsert('M','Test','1 rue','Alger','Alger') id")
  )[0]!.id as string;
  await act(w.u.buyer1, "select cart_set_item($1,2)", [sku]);
  await act(w.u.buyer1, "select cart_set_item($1,3)", [sku2]);
  await act(w.u.buyer1, "select checkout_with_payment($1,'cle-reorder-0001-xxxx','cod') r", [addr]);
  order = (await db.admin.query("select id from orders where buyer_id=$1", [w.u.buyer1])).rows[0]
    .id;
});
afterAll(async () => db.drop());

const cart = async (u: string) =>
  (
    await act(
      u,
      "select s.code, c.quantity from cart_items c join skus s on s.id=c.sku_id order by s.code",
    )
  ).map((r) => `${r.code}:${r.quantity}`);

describe("réapprovisionnement", () => {
  it("remet toutes les lignes au panier avec les mêmes quantités", async () => {
    const r = (await act(w.u.buyer1, "select order_reorder($1) r", [order]))[0]!.r as {
      added: number;
      skipped: unknown[];
    };
    expect(r.added).toBe(2);
    expect(r.skipped).toEqual([]);
    expect(await cart(w.u.buyer1)).toEqual(["A1:2", "B1:3"]);
  });
  it("répété : les quantités s'additionnent sans dépasser la borne", async () => {
    await act(w.u.buyer1, "select order_reorder($1) r", [order]);
    expect(await cart(w.u.buyer1)).toEqual(["A1:4", "B1:6"]);
  });
  it("un article devenu indisponible est signalé avec son motif, sans bloquer les autres", async () => {
    await db.admin.query("delete from cart_items");
    await db.admin.query("update products set status='archived' where id=$1", [product2]);
    const r = (await act(w.u.buyer1, "select order_reorder($1) r", [order]))[0]!.r as {
      added: number;
      skipped: { sku: string; reason: string }[];
    };
    expect(r.added).toBe(1);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0]).toMatchObject({ sku: "B1" });
    expect(r.skipped[0]!.reason).toMatch(/indisponible/);
    expect(await cart(w.u.buyer1)).toEqual(["A1:2"]);
  });
  it("un total au panier au-delà de 999 est signalé, jamais tronqué en silence", async () => {
    await db.admin.query("delete from cart_items");
    await db.admin.query("update products set status='active' where id=$1", [product2]);
    await act(w.u.buyer1, "select cart_set_item($1,999)", [sku]);
    const r = (await act(w.u.buyer1, "select order_reorder($1) r", [order]))[0]!.r as {
      added: number;
      skipped: { sku: string }[];
    };
    expect(r.skipped.map((x) => x.sku)).toEqual(["A1"]);
    expect(r.added).toBe(1);
    expect(await cart(w.u.buyer1)).toEqual(["A1:999", "B1:3"]);
  });
  it("toute écriture du panier d'un acheteur passe par le même verrou que la reprise", async () => {
    const def = (
      await db.admin.query(
        "select pg_get_functiondef('public.cart_set_item(uuid,integer)'::regprocedure) d",
      )
    ).rows[0].d as string;
    const reorder = (
      await db.admin.query(
        "select pg_get_functiondef('public.order_reorder(uuid)'::regprocedure) d",
      )
    ).rows[0].d as string;
    for (const d of [def, reorder])
      expect(d).toContain("pg_advisory_xact_lock(hashtextextended('cart:' || me::text, 0))");
  });
  it("seul l'acheteur de la commande peut la reprendre ; anonyme refusé", async () => {
    expect(await errorOf(act(w.u.buyer2, "select order_reorder($1)", [order]))).toMatch(
      /introuvable/,
    );
    await db.admin.query("set role anon");
    await expect(db.admin.query("select order_reorder($1)", [order])).rejects.toThrow(
      /permission denied/,
    );
    await db.admin.query("reset role");
  });
});
