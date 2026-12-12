import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Valeurs par défaut des retours (B2C 7 jours tout motif ; B2B défaut/non-conformité seulement) : brouillons, double validation. Données fictives. */
let db: Db;
let w: World;
let sku: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);
const deliveredOrder = async (daysAgo = 1, qty = 2, b2b = false) => {
  const id = (
    await db.admin.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,'delivered',$3,'{}') returning id",
      [w.u.buyer1, w.s.a1, qty * 1000],
    )
  ).rows[0].id as string;
  await db.admin.query(
    "insert into order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity) values ($1,$2,'R1','Produit',1000,$3)",
    [id, sku, qty],
  );
  await db.admin.query(
    "insert into order_events (order_id, status, reason, created_at) values ($1,'delivered','test', now() - make_interval(days => $2))",
    [id, daysAgo],
  );
  if (b2b) {
    await db.admin.query(
      "insert into quotes (buyer_org_id, store_id, requested_by, requested_lines, status, order_id) values ((select id from organizations limit 1),$1,$2,'[]','accepted',$3)",
      [w.s.a1, w.u.buyer1, id],
    );
  }
  return id;
};

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (
    await act(w.u.admin, "select category_upsert('cat',null,'C','ف',true,'t') id", [], adm)
  )[0]!.id!;
  const p = (
    await act(w.u.sellerA, "select product_create($1,$2,'Produit',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id!;
  sku = (await act(w.u.sellerA, "select sku_upsert($1,'R1','unité',100,1000,'both') id", [p]))[0]!
    .id!;
  await act(w.u.sellerA, "select stock_adjust($1,'L1',10,null,'réception') id", [sku]);
});

afterAll(async () => db.drop());

describe("retours : valeurs par défaut proposées", () => {
  it("réservé à l'administration ; crée deux brouillons, une seule fois ; rien d'actif avant double validation", async () => {
    expect(await errorOf(act(w.u.buyer1, "select config_propose_return_defaults() n"))).toMatch(
      /Permission/,
    );
    expect((await act(w.u.admin, "select config_propose_return_defaults() n", [], adm))[0]!.n).toBe(
      2,
    );
    expect((await act(w.u.admin, "select config_propose_return_defaults() n", [], adm))[0]!.n).toBe(
      0,
    );
    const o = await deliveredOrder(1);
    expect(await errorOf(act(w.u.buyer1, "select return_request($1,'x')", [o]))).toMatch(
      /non configurés/,
    );
    for (const v of [1, 2]) {
      await act(
        w.u.admin,
        "select config_set_status('orders.returns',$1,'validated','t')",
        [v],
        adm,
      );
      await act(w.u.admin2, "select config_set_status('orders.returns',$1,'active','t')", [v], adm);
    }
  });
  it("B2C : changement d'avis accepté dans les 7 jours, refusé au-delà", async () => {
    const ok = await deliveredOrder(6);
    await act(w.u.buyer1, "select return_request($1,'je change d''avis','change_of_mind')", [ok]);
    const late = await deliveredOrder(8);
    expect(
      await errorOf(act(w.u.buyer1, "select return_request($1,'x','change_of_mind')", [late])),
    ).toMatch(/Délai/);
  });
  it("B2B (commande issue d'un devis) : changement d'avis refusé, défaut accepté sous 7 jours, refusé au-delà", async () => {
    const o = await deliveredOrder(2, 1, true);
    expect(
      await errorOf(act(w.u.buyer1, "select return_request($1,'x','change_of_mind')", [o])),
    ).toMatch(/n'est pas accepté/);
    await act(w.u.buyer1, "select return_request($1,'défaut constaté','defect')", [o]);
    const late = await deliveredOrder(9, 1, true);
    expect(
      await errorOf(act(w.u.buyer1, "select return_request($1,'x','defect')", [late])),
    ).toMatch(/Délai/);
  });
});

describe("produits périssables", () => {
  it("indicateur réservé à la boutique ; retour du périssable seulement pour défaut, délai raccourci possible", async () => {
    const p = (await db.admin.query("select product_id from skus where id=$1", [sku])).rows[0]
      .product_id;
    expect(await errorOf(act(w.u.sellerB, "select product_set_perishable($1,true)", [p]))).toMatch(
      /store.manage/,
    );
    await act(w.u.sellerA, "select product_set_perishable($1,true)", [p]);
    const o = await deliveredOrder(2);
    expect(
      await errorOf(act(w.u.buyer1, "select return_request($1,'x','change_of_mind')", [o])),
    ).toMatch(/périssable/);
    await act(w.u.buyer1, "select return_request($1,'pourri à la livraison','defect')", [o]);
    await db.admin.query("update products set perishable=false where id=$1", [p]);
  });
});
