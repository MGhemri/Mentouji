import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, mkOrg, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Frais de livraison à la charge de l'acheteur, calculés au passage de commande. Montants fictifs de test. */
let db: Db;
let w: World;
let sku: string;
let addr: string;
let n = 0;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, unknown>>(sql, params), opts);
const place = async (fn = "checkout_with_payment($1,$2,'cod')") => {
  await act(w.u.buyer1, "select cart_set_item($1,2)", [sku]);
  return act(w.u.buyer1, `select ${fn} r`, [addr, `cle-livraison-${++n}-xxxxxxxx`]);
};
const lastFee = async () =>
  Number(
    (
      await db.admin.query(
        "select delivery_fee_cents f from orders order by created_at desc limit 1",
      )
    ).rows[0].f,
  );

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (
    await act(w.u.admin, "select category_upsert('cat',null,'C','ف',true,'t') id", [], adm)
  )[0]!.id as string;
  const product = (
    await act(w.u.sellerA, "select product_create($1,$2,'Produit',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id as string;
  sku = (
    await act(w.u.sellerA, "select sku_upsert($1,'P1','unité',100,1000,'both') id", [product])
  )[0]!.id as string;
  await act(w.u.sellerA, "select sku_set_rules($1,4,2,$2::jsonb)", [
    sku,
    JSON.stringify([{ min: 4, max: null, price_cents: 800 }]),
  ]);
  await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [product]);
  await act(w.u.admin, "select product_set_status($1,'active','conforme')", [product], adm);
  await act(w.u.sellerA, "select stock_adjust($1,'L1',100,null,'réception') id", [sku]);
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
  addr = (await act(w.u.buyer1, "select address_upsert('M','Test','1 rue','Alger','Alger') id"))[0]!
    .id as string;
});
afterAll(async () => db.drop());

const prices = (kind: string, owner: string, rows: object[]) =>
  act(w.u.sellerA, "select delivery_prices_save($1,$2,$3::jsonb) n", [
    kind,
    owner,
    JSON.stringify(rows),
  ]);

describe("frais de livraison au checkout", () => {
  it("par défaut le mode est inactif : aucun frais", async () => {
    await place();
    expect(await lastFee()).toBe(0);
  });
  it("on ne peut pas l'activer sans prix saisi, ni sans motif, ni sans droit", async () => {
    expect(
      await errorOf(act(w.u.admin, "select delivery_fee_mode_set(true,'test')", [], adm)),
    ).toMatch(/Aucun prix/);
    expect(await errorOf(act(w.u.sellerA, "select delivery_fee_mode_set(false,'test')"))).toMatch(
      /config\.manage/,
    );
    expect(
      await errorOf(act(w.u.admin, "select delivery_fee_mode_set(false,'')", [], adm)),
    ).toMatch(/Motif/);
  });
  it("source « boutique » : la boutique saisit ses prix par wilaya, public et business ; une autre boutique ne le peut pas", async () => {
    expect(
      await errorOf(
        act(w.u.sellerB, "select delivery_prices_save('store',$1,'[]'::jsonb)", [w.s.a1]),
      ),
    ).toMatch(/store\.manage/);
    await prices("store", w.s.a1, [
      { wilaya: "16", audience: "public", fee_cents: 350 },
      { wilaya: "16", audience: "business", fee_cents: 500 },
    ]);
    await act(w.u.admin, "select delivery_fee_mode_set(true,'test')", [], adm);
    await act(w.u.buyer1, "select cart_set_item($1,2)", [sku]);
    const q = (await act(w.u.buyer1, "select cart_delivery_quote($1) q", [addr]))[0]!.q as {
      enabled: boolean;
      stores: { fee_cents: number }[];
    };
    expect(q.enabled).toBe(true);
    expect(q.stores[0]!.fee_cents).toBe(350);
    await place();
    expect(await lastFee()).toBe(350);
    const o = (
      await db.admin.query("select total_cents t from orders order by created_at desc limit 1")
    ).rows[0];
    expect(Number(o.t)).toBe(2000); // le frais n'entre pas dans le total des articles
  });
  it("le tarif business s'applique à un acheteur professionnel", async () => {
    const ba = (
      await act(w.u.bizX, "select address_upsert('P','Pro','1 rue','Alger','Alger') id")
    )[0]!.id as string;
    await act(w.u.bizX, "select cart_set_item($1,4)", [sku]);
    const q = (await act(w.u.bizX, "select cart_delivery_quote($1) q", [ba]))[0]!.q as {
      stores: { fee_cents: number }[];
    };
    expect(q.stores[0]!.fee_cents).toBe(500);
  });
  it("commande B2B : quantité minimale et prix dégressif revérifiés par le serveur, frais business appliqué", async () => {
    const ba = (await db.admin.query("select id from buyer_addresses where user_id=$1", [w.u.bizX]))
      .rows[0].id as string;
    expect(await errorOf(act(w.u.bizX, "select cart_set_item($1,2)", [sku]))).toMatch(/MOQ/);
    await act(w.u.bizX, "select cart_set_item($1,4)", [sku]);
    await act(w.u.bizX, "select checkout_with_payment($1,$2,'cod')", [
      ba,
      "cle-b2b-ok-xxxxxxxxxxx",
    ]);
    const o = (
      await db.admin.query(
        "select total_cents t, delivery_fee_cents f from orders where buyer_id=$1",
        [w.u.bizX],
      )
    ).rows[0];
    expect(Number(o.t)).toBe(3200); // 4 × 800 (palier), pas 4 × 1 000
    expect(Number(o.f)).toBe(500);
  });
  it("le chemin simulé historique applique aussi le frais", async () => {
    await place("checkout_simulated($1,$2)");
    expect(await lastFee()).toBe(350);
  });
  it("wilaya non livrée : commande refusée", async () => {
    const other = (
      await act(w.u.buyer1, "select address_upsert('M2','Test','2 rue','Oran','Oran') id")
    )[0]!.id as string;
    await act(w.u.buyer1, "select cart_set_item($1,1)", [sku]);
    expect(
      await errorOf(
        act(w.u.buyer1, "select checkout_with_payment($1,$2,'cod')", [
          other,
          "cle-livraison-oran-xxxxx",
        ]),
      ),
    ).toMatch(/non tarifée/);
  });
  it("source « société de livraison » : ses prix remplacent ceux des boutiques ; seul le prestataire ou la logistique les saisit", async () => {
    const org = await mkOrg(db, "LOGISTICS", "Transporteur test", null);
    const prov = (
      await act(
        w.u.admin,
        "select logistics_upsert_provider($1,'Transporteur test','active','test') id",
        [org],
        adm,
      )
    )[0]!.id as string;
    expect(
      await errorOf(
        act(w.u.sellerA, "select delivery_prices_save('provider',$1,'[]'::jsonb)", [prov]),
      ),
    ).toMatch(/logistique/);
    expect(
      await errorOf(act(w.u.admin, "select delivery_config_set('provider',null,'test')", [], adm)),
    ).toMatch(/Prestataire/);
    await act(w.u.admin, "select delivery_config_set('provider',$1,'test')", [prov], adm);
    await act(
      w.u.admin,
      "select delivery_prices_save('provider',$1,$2::jsonb)",
      [prov, JSON.stringify([{ wilaya: "16", audience: "public", fee_cents: 700 }])],
      adm,
    );
    await place();
    expect(await lastFee()).toBe(700);
    await act(
      w.u.admin,
      "select delivery_prices_save('provider',$1,$2::jsonb)",
      [prov, JSON.stringify([{ wilaya: "16", audience: "public", fee_cents: null }])],
      adm,
    );
    await act(w.u.buyer1, "select cart_set_item($1,1)", [sku]);
    expect(
      await errorOf(
        act(w.u.buyer1, "select checkout_with_payment($1,$2,'cod')", [
          addr,
          "cle-livraison-sans-prix-x",
        ]),
      ),
    ).toMatch(/non tarifée/);
  });
  it("désactivation journalisée", async () => {
    await act(w.u.admin, "select delivery_fee_mode_set(false,'retour arrière')", [], adm);
    const a = await db.admin.query(
      "select count(*)::int c from audit_events where action='delivery.fee_mode_set'",
    );
    expect(a.rows[0].c).toBe(2);
  });
});
