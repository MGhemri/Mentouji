import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Retour après livraison : fenêtre configurable (aucune règle = refus), décision du vendeur, réception, remise en stock, remboursement simulé. Données fictives. */
let db: Db;
let w: World;
let sku: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);
const stock = async () =>
  Number(
    (
      await db.admin.query(
        "select coalesce(sum(quantity_on_hand),0) n from stock_lots where sku_id=$1",
        [sku],
      )
    ).rows[0].n,
  );
const deliveredOrder = async (daysAgo = 1, qty = 2) => {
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

describe("retour après livraison", () => {
  it("sans règle de fenêtre configurée, aucun retour n'est possible", async () => {
    const o = await deliveredOrder();
    expect(await errorOf(act(w.u.buyer1, "select return_request($1,'abîmé')", [o]))).toMatch(
      /non configurés/,
    );
  });
  it("règle activée (7 jours) : refus hors délai, avant livraison, par un tiers, sans motif ; un seul retour par commande", async () => {
    const v = (
      await act(
        w.u.admin,
        "select config_create_draft('orders.returns','global',null,0,'2026-01-01',null,'{\"window_days\":7}','test') v",
        [],
        adm,
      )
    )[0]!.v;
    await act(w.u.admin, "select config_set_status('orders.returns',$1,'validated','t')", [v], adm);
    await act(w.u.admin2, "select config_set_status('orders.returns',$1,'active','t')", [v], adm);
    const late = await deliveredOrder(10);
    expect(await errorOf(act(w.u.buyer1, "select return_request($1,'x')", [late]))).toMatch(
      /Délai/,
    );
    const fresh = await deliveredOrder(1);
    expect(await errorOf(act(w.u.buyer2, "select return_request($1,'x')", [fresh]))).toMatch(
      /introuvable/,
    );
    expect(await errorOf(act(w.u.buyer1, "select return_request($1,'  ')", [fresh]))).toMatch(
      /Motif/,
    );
    const pending = (
      await db.admin.query(
        "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,'shipped',1000,'{}') returning id",
        [w.u.buyer1, w.s.a1],
      )
    ).rows[0].id;
    expect(await errorOf(act(w.u.buyer1, "select return_request($1,'x')", [pending]))).toMatch(
      /après livraison/,
    );
    await act(w.u.buyer1, "select return_request($1,'abîmé')", [fresh]);
    expect(await errorOf(act(w.u.buyer1, "select return_request($1,'encore')", [fresh]))).toMatch(
      /existe déjà/,
    );
  });
  it("décision par le vendeur de la boutique, réception : stock remis, commande retournée, remboursement simulé", async () => {
    const o = await deliveredOrder(2, 3);
    const rid = (await act(w.u.buyer1, "select return_request($1,'trop petit') id", [o]))[0]!.id!;
    expect(await errorOf(act(w.u.sellerB, "select return_decide($1,true,null)", [rid]))).toMatch(
      /store.manage/,
    );
    expect(await errorOf(act(w.u.sellerA, "select return_receive($1)", [rid]))).toMatch(
      /non approuvé/,
    );
    await act(w.u.sellerA, "select return_decide($1,true,null)", [rid]);
    expect(await errorOf(act(w.u.sellerA, "select return_decide($1,true,null)", [rid]))).toMatch(
      /déjà prise/,
    );
    const before = await stock();
    await act(w.u.sellerA, "select return_receive($1)", [rid]);
    expect(await stock()).toBe(before + 3);
    expect(
      (await db.admin.query("select status from orders where id=$1", [o])).rows[0].status,
    ).toBe("returned");
    const ev = await db.admin.query(
      "select reason from order_events where order_id=$1 and status='returned'",
      [o],
    );
    expect(ev.rows[0].reason).toMatch(/remboursement simulé/);
    expect(await errorOf(act(w.u.sellerA, "select return_receive($1)", [rid]))).toMatch(
      /non approuvé/,
    );
  });
  it("refus du vendeur : motif obligatoire, aucun mouvement de stock", async () => {
    const o = await deliveredOrder(1, 1);
    const rid = (await act(w.u.buyer1, "select return_request($1,'raison') id", [o]))[0]!.id!;
    expect(await errorOf(act(w.u.sellerA, "select return_decide($1,false,'')", [rid]))).toMatch(
      /Motif/,
    );
    const before = await stock();
    await act(w.u.sellerA, "select return_decide($1,false,'produit utilisé')", [rid]);
    expect(await stock()).toBe(before);
    expect(
      (await db.admin.query("select status from order_returns where id=$1", [rid])).rows[0].status,
    ).toBe("rejected");
  });
});
