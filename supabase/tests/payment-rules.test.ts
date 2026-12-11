import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Règles de paiement : choix par boutique et par produit, acompte, blocage après refus, preuve validée, expiration. Données fictives. */
let db: Db;
let w: World;
let sku: string;
let product: string;
let addr: string;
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
let n = 0;
const checkout = async (method: string) => {
  await act(w.u.buyer1, "select cart_set_item($1,2)", [sku]);
  const r = await act(w.u.buyer1, `select checkout_with_payment($1,$2,'${method}') r`, [
    addr,
    `cle-paiement-${++n}-xxxxxxxx`,
  ]);
  return (r[0]!.r as unknown as { order_ids: string[] }).order_ids[0]!;
};
const tryCheckout = async (method: string) => {
  await act(w.u.buyer1, "select cart_set_item($1,2)", [sku]);
  return errorOf(
    act(w.u.buyer1, `select checkout_with_payment($1,$2,'${method}')`, [
      addr,
      `cle-paiement-${++n}-xxxxxxxx`,
    ]),
  );
};
const activate = async (key: string, params: string) => {
  const v = (
    await act(
      w.u.admin,
      `select config_create_draft('${key}','global',null,0,'2026-01-01',null,'${params}','test') v`,
      [],
      adm,
    )
  )[0]!.v;
  await act(w.u.admin, `select config_set_status('${key}',$1,'validated','t')`, [v], adm);
  await act(w.u.admin2, `select config_set_status('${key}',$1,'active','t')`, [v], adm);
};
const statusOf = async (id: string) =>
  (await db.admin.query("select status from orders where id=$1", [id])).rows[0].status;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (
    await act(w.u.admin, "select category_upsert('cat',null,'C','ف',true,'t') id", [], adm)
  )[0]!.id!;
  product = (
    await act(w.u.sellerA, "select product_create($1,$2,'Produit',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id!;
  sku = (
    await act(w.u.sellerA, "select sku_upsert($1,'P1','unité',100,1000,'both') id", [product])
  )[0]!.id!;
  await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [product]);
  await act(w.u.admin, "select product_set_status($1,'active','conforme')", [product], adm);
  await act(w.u.sellerA, "select stock_adjust($1,'L1',100,null,'réception') id", [sku]);
  await activate("stock.reservation", '{"ttl_seconds":600}');
  addr = (await act(w.u.buyer1, "select address_upsert('M','Test','1 rue','Alger','Alger') id"))[0]!
    .id!;
});
afterAll(async () => db.drop());

describe("modes de paiement", () => {
  it("un mode non proposé par la boutique est refusé ; le choix par produit remplace celui de la boutique", async () => {
    expect(await tryCheckout("cod")).toMatch(/non proposé/);
    await act(w.u.sellerA, "select store_payment_method_set($1,'cod',true)", [w.s.a1]);
    await act(w.u.sellerA, "select store_payment_method_set($1,'baridimob',true)", [w.s.a1]);
    const o = await checkout("cod");
    expect(await statusOf(o)).toBe("paid_simulated");
    await act(w.u.sellerA, "select product_payment_method_set($1,'transfer',true)", [product]);
    expect(await tryCheckout("cod")).toMatch(/non proposé/);
    expect(
      await errorOf(
        act(w.u.sellerB, "select product_payment_method_set($1,'cod',true)", [product]),
      ),
    ).toMatch(/store.manage/);
    await act(w.u.sellerA, "select product_payment_method_set($1,'cod',true)", [product]);
    await act(w.u.sellerA, "select product_payment_method_set($1,'baridimob',true)", [product]);
  });
});

describe("preuve de paiement", () => {
  it("sans délai configuré, pas de commande en attente ; puis délais 48 h / 24 h périssable", async () => {
    expect(await tryCheckout("baridimob")).toMatch(/non configurés/);
    expect(
      (await act(w.u.admin, "select config_propose_payment_defaults() n", [], adm))[0]!.n,
    ).toBe(1);
    const v = (
      await db.admin.query(
        "select version from config_rule_versions where rule_key='orders.payment'",
      )
    ).rows[0].version;
    await act(w.u.admin, "select config_set_status('orders.payment',$1,'validated','t')", [v], adm);
    await act(w.u.admin2, "select config_set_status('orders.payment',$1,'active','t')", [v], adm);
    const o = await checkout("baridimob");
    expect(await statusOf(o)).toBe("awaiting_payment");
    const h = (
      await db.admin.query(
        "select extract(epoch from payment_due_at - now())/3600 h from orders where id=$1",
        [o],
      )
    ).rows[0].h;
    expect(Number(h)).toBeGreaterThan(47);
    await act(w.u.sellerA, "select product_set_perishable($1,true)", [product]);
    const p = await checkout("baridimob");
    const h2 = (
      await db.admin.query(
        "select extract(epoch from payment_due_at - now())/3600 h from orders where id=$1",
        [p],
      )
    ).rows[0].h;
    expect(Number(h2)).toBeLessThan(25);
    await act(w.u.sellerA, "select product_set_perishable($1,false)", [product]);
  });
  it("preuve : dépôt par l'acheteur, refus motivé, acceptation par le back-office qui confirme la commande", async () => {
    const o = await checkout("baridimob");
    const sha = "a".repeat(64);
    expect(
      await errorOf(act(w.u.buyer2, "select payment_proof_register($1,'p',$2)", [o, sha])),
    ).toMatch(/introuvable/);
    const pid = (
      await act(w.u.buyer1, "select payment_proof_register($1,'p/1',$2) id", [o, sha])
    )[0]!.id!;
    expect(
      await errorOf(act(w.u.buyer1, "select payment_proof_register($1,'p/2',$2)", [o, sha])),
    ).toMatch(/déjà/);
    expect(
      await errorOf(act(w.u.sellerA, "select payment_proof_decide($1,true,null)", [pid])),
    ).toMatch(/Permission/);
    expect(
      await errorOf(act(w.u.admin, "select payment_proof_decide($1,false,'')", [pid], adm)),
    ).toMatch(/Motif/);
    await act(w.u.admin, "select payment_proof_decide($1,false,'illisible')", [pid], adm);
    expect(await statusOf(o)).toBe("awaiting_payment");
    const pid2 = (
      await act(w.u.buyer1, "select payment_proof_register($1,'p/3',$2) id", [o, sha])
    )[0]!.id!;
    await act(w.u.admin, "select payment_proof_decide($1,true,null)", [pid2], adm);
    expect(await statusOf(o)).toBe("paid_simulated");
  });
  it("sans preuve dans le délai : annulation automatique et stock remis", async () => {
    const before = await stock();
    const b = await checkout("baridimob");
    expect(await stock()).toBe(before - 2);
    await db.admin.query(
      "update orders set payment_due_at = now() - interval '1 minute' where id=$1",
      [b],
    );
    const r = await db.admin.query("select payment_expire_overdue() n");
    expect(r.rows[0].n).toBeGreaterThanOrEqual(1);
    expect(await statusOf(b)).toBe("cancelled");
    expect(await stock()).toBe(before);
    const late = await checkout("baridimob");
    await db.admin.query(
      "update orders set payment_due_at = now() - interval '1 minute' where id=$1",
      [late],
    );
    expect(
      await errorOf(
        act(w.u.buyer1, "select payment_proof_register($1,'p/9',$2)", [late, "b".repeat(64)]),
      ),
    ).toMatch(/dépassé/);
  });
});

describe("acompte et refus à la livraison", () => {
  it("acompte : la commande à la livraison attend la preuve de l'acompte (montant arrondi au supérieur)", async () => {
    await act(w.u.sellerA, "select store_deposit_set($1,30)", [w.s.a1]);
    expect(await errorOf(act(w.u.sellerA, "select store_deposit_set($1,100)", [w.s.a1]))).toMatch(
      /Acompte/,
    );
    const o = await checkout("cod");
    const r = (
      await db.admin.query("select status, deposit_cents, total_cents from orders where id=$1", [o])
    ).rows[0];
    expect(r.status).toBe("awaiting_payment");
    expect(Number(r.deposit_cents)).toBe(Math.ceil(Number(r.total_cents) * 0.3));
    await act(w.u.sellerA, "select store_deposit_set($1,null)", [w.s.a1]);
  });
  it("après N refus à la livraison (règle active), le paiement à la livraison est bloqué", async () => {
    const o = await checkout("cod");
    await db.admin.query("update orders set status='shipped' where id=$1", [o]);
    const before = await stock();
    expect(await errorOf(act(w.u.sellerB, "select order_refuse_delivery($1,'x')", [o]))).toMatch(
      /store.manage/,
    );
    expect(await errorOf(act(w.u.sellerA, "select order_refuse_delivery($1,' ')", [o]))).toMatch(
      /Motif/,
    );
    await act(w.u.sellerA, "select order_refuse_delivery($1,'client absent')", [o]);
    expect(await statusOf(o)).toBe("refused");
    expect(await stock()).toBe(before + 2);
    for (let i = 0; i < 2; i++) {
      await db.admin.query(
        "insert into orders (buyer_id, store_id, status, total_cents, address, payment_method) values ($1,$2,'refused',1000,'{}','cod')",
        [w.u.buyer1, w.s.a1],
      );
    }
    expect(await tryCheckout("cod")).toMatch(/indisponible après 3 refus/);
    expect(await statusOf(await checkout("baridimob"))).toBe("awaiting_payment");
  });
});

describe("retrait d'une preuve", () => {
  it("l'acheteur retire sa preuve en attente et peut en redéposer une ; un tiers ne le peut pas", async () => {
    const o = await checkout("baridimob");
    const sha = "c".repeat(64);
    const pid = (
      await act(w.u.buyer1, "select payment_proof_register($1,'p/w1',$2) id", [o, sha])
    )[0]!.id!;
    expect(await errorOf(act(w.u.buyer2, "select payment_proof_withdraw($1)", [pid]))).toMatch(
      /introuvable/,
    );
    await act(w.u.buyer1, "select payment_proof_withdraw($1)", [pid]);
    await act(w.u.buyer1, "select payment_proof_register($1,'p/w2',$2) id", [o, sha]);
    const seen = await act(
      w.u.sellerA,
      "select count(*)::int n from payment_proofs where order_id=$1",
      [o],
    );
    expect(seen[0]!.n).toBe(2);
  });
});

describe("annulation d'une commande en attente", () => {
  it("l'acheteur annule une commande en attente de preuve : stock remis", async () => {
    const before = await stock();
    const o = await checkout("baridimob");
    expect(await stock()).toBe(before - 2);
    await act(w.u.buyer1, "select order_cancel($1,'changement de plan')", [o]);
    expect(await statusOf(o)).toBe("cancelled");
    expect(await stock()).toBe(before);
  });
});
