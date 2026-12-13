import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, mkOrg, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Annulation de commande : droits, statuts, remise en stock tracée, remboursement simulé, audit. Données fictives. */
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
const mkOrder = async (status: string, qty = 3) => {
  const id = (
    await db.admin.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,$3,$4,'{}') returning id",
      [w.u.buyer1, w.s.a1, status, qty * 1000],
    )
  ).rows[0].id as string;
  await db.admin.query(
    "insert into order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity) values ($1,$2,'C1','Produit',1000,$3)",
    [id, sku, qty],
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
  sku = (await act(w.u.sellerA, "select sku_upsert($1,'C1','unité',100,1000,'both') id", [p]))[0]!
    .id!;
  await act(w.u.sellerA, "select stock_adjust($1,'L1',10,null,'réception') id", [sku]);
});
afterAll(async () => db.drop());

describe("annulation de commande", () => {
  it("l'acheteur annule avant préparation : stock remis en lot RETOUR, mouvement tracé, événement, audit", async () => {
    const o = await mkOrder("paid_simulated");
    const before = await stock();
    await act(w.u.buyer1, "select order_cancel($1,'changement d''avis')", [o]);
    expect(await stock()).toBe(before + 3);
    expect(
      (await db.admin.query("select status from orders where id=$1", [o])).rows[0].status,
    ).toBe("cancelled");
    const mv = await db.admin.query(
      "select delta, kind from inventory_movements m join stock_lots l on l.id=m.lot_id where l.sku_id=$1 and kind='return'",
      [sku],
    );
    expect(mv.rows).toEqual([{ delta: 3, kind: "return" }]);
    const ev = await db.admin.query(
      "select reason from order_events where order_id=$1 and status='cancelled'",
      [o],
    );
    expect(ev.rows[0].reason).toMatch(/remboursement simulé/);
    expect(
      Number(
        (await db.admin.query("select count(*) n from audit_events where action='order.cancelled'"))
          .rows[0].n,
      ),
    ).toBeGreaterThanOrEqual(1);
  });
  it("une seconde annulation est refusée : le stock n'est pas remis deux fois", async () => {
    const o = await mkOrder("paid_simulated", 2);
    await act(w.u.buyer1, "select order_cancel($1,'x')", [o]);
    const before = await stock();
    expect(await errorOf(act(w.u.buyer1, "select order_cancel($1,'x')", [o]))).toMatch(
      /impossible/,
    );
    expect(await stock()).toBe(before);
  });
  it("l'acheteur ne peut plus annuler en préparation ; le vendeur le peut ; plus après expédition", async () => {
    const o = await mkOrder("preparing");
    expect(await errorOf(act(w.u.buyer1, "select order_cancel($1,'x')", [o]))).toMatch(
      /impossible/,
    );
    await act(w.u.sellerA, "select order_cancel($1,'rupture fournisseur')", [o]);
    const shipped = await mkOrder("shipped");
    expect(await errorOf(act(w.u.sellerA, "select order_cancel($1,'x')", [shipped]))).toMatch(
      /impossible/,
    );
  });
  it("tiers, autre vendeur et anonyme : commande introuvable ; motif obligatoire", async () => {
    const o = await mkOrder("paid_simulated");
    expect(await errorOf(act(w.u.buyer2, "select order_cancel($1,'x')", [o]))).toMatch(
      /introuvable/,
    );
    expect(await errorOf(act(w.u.sellerB, "select order_cancel($1,'x')", [o]))).toMatch(
      /introuvable/,
    );
    expect(await errorOf(act(w.u.buyer1, "select order_cancel($1,'  ')", [o]))).toMatch(/Motif/);
    expect(
      await errorOf(as(db, null, (q) => q("select order_cancel($1,'x')", [o]), { commit: true })),
    ).toBeTruthy();
  });
  it("refusée si une expédition est affectée (affectation par la vraie procédure)", async () => {
    const orgL = await mkOrg(db, "LOGISTICS", "Prestataire fictif", w.t1);
    const provider = (
      await act(w.u.admin, "select logistics_upsert_provider($1,'P1','active','t') id", [orgL], adm)
    )[0]!.id;
    const o = await mkOrder("preparing");
    await act(w.u.admin, "select shipment_assign($1,$2,'t')", [o, provider], adm);
    expect(
      Number(
        (await db.admin.query("select count(*) n from shipments where order_id=$1", [o])).rows[0].n,
      ),
    ).toBe(1);
    expect(await errorOf(act(w.u.sellerA, "select order_cancel($1,'x')", [o]))).toMatch(
      /expédition/,
    );
  });
});
