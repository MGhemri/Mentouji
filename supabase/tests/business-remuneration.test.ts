import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Rémunération B2B : coût de service sur les achats pros (gratuités), commission B2B réduite, mise en avant payante. Données fictives. */
let db: Db;
let w: World;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);
const activate = async (key: string, params: string, priority = 0) => {
  const v = (
    await act(
      w.u.admin,
      `select config_create_draft('${key}','global',null,${priority},'2026-01-01',null,'${params}','test') v`,
      [],
      adm,
    )
  )[0]!.v;
  await act(w.u.admin, `select config_set_status('${key}',$1,'validated','t')`, [v], adm);
  await act(w.u.admin2, `select config_set_status('${key}',$1,'active','t')`, [v], adm);
};
const order = async (buyer: string, total: number, day: number, b2b: boolean) => {
  const id = (
    await db.admin.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address, created_at) values ($1,$2,'delivered',$3,'{}',$4) returning id",
      [buyer, w.s.a1, total, `2026-11-${String(day).padStart(2, "0")}`],
    )
  ).rows[0].id as string;
  if (b2b)
    await db.admin.query(
      "insert into quotes (buyer_org_id, store_id, requested_by, requested_lines, status, order_id) values ($1,$2,$3,'[]','accepted',$4)",
      [w.orgX, w.s.a1, buyer, id],
    );
  return id;
};

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("rémunération B2B", () => {
  it("valeurs proposées : gratuités décidées, taux et prix à fixer (null) ; réservé à l'administration ; une seule fois", async () => {
    expect(
      await errorOf(act(w.u.sellerA, "select config_propose_business_defaults()", [], adm)),
    ).toMatch(/Permission/);
    expect(
      (await act(w.u.admin, "select config_propose_business_defaults() n", [], adm))[0]!.n,
    ).toBe(2);
    expect(
      (await act(w.u.admin, "select config_propose_business_defaults() n", [], adm))[0]!.n,
    ).toBe(0);
    const r = (
      await db.admin.query(
        "select params from config_rule_versions where rule_key='billing.business'",
      )
    ).rows[0];
    expect(r.params).toMatchObject({
      service_fee_percent: null,
      free_purchases: 3,
    });
  });
  it("sans prix configuré, la mise en avant est indisponible", async () => {
    await activate("billing.featured", '{"price_cents_per_month":null}');
    expect(await errorOf(act(w.u.sellerA, "select store_feature_buy($1,1)", [w.s.a1]))).toMatch(
      /non configurée/,
    );
  });
  it("mise en avant : achat par la boutique, un tiers refusé, facturée avec la facture mensuelle", async () => {
    await activate("billing.featured", '{"price_cents_per_month":100000}', 1);
    expect(await errorOf(act(w.u.sellerB, "select store_feature_buy($1,1)", [w.s.a1]))).toMatch(
      /store.manage/,
    );
    await act(w.u.sellerA, "select store_feature_buy($1,2)", [w.s.a1]);
    const f = (await db.admin.query("select price_cents, billed from store_featured")).rows[0];
    expect(Number(f.price_cents)).toBe(200000);
    expect(f.billed).toBe(false);
    expect((await db.admin.query("select iam.store_is_featured($1) f", [w.s.a1])).rows[0].f).toBe(
      true,
    );
  });
  it("facture vendeur : commission B2C 8 %, B2B réduite 5 %, mise en avant ; coût de service B2B à partir du 4e achat", async () => {
    await activate(
      "billing.seller",
      '{"monthly_fee_cents":0,"commission_percent":8,"b2b_commission_percent":5,"due_days":15,"suspend_after_days":7}',
    );
    await activate(
      "billing.business",
      '{"service_fee_percent":3,"free_purchases":3,"due_days":15}',
    );
    await act(w.u.admin, "select seller_contract_set($1,'C-A','2026-10-01',true)", [w.orgA], adm);
    await order(w.u.buyer1, 1000000, 10, false);
    await order(w.u.bizX, 1000000, 11, true);
    for (const d of [12, 13, 14, 15]) await order(w.u.bizX, 100000, d, true);
    expect((await act(w.u.admin, "select billing_generate('2026-11-01') n", [], adm))[0]!.n).toBe(
      2,
    );
    const seller = (
      await db.admin.query(
        "select amount_cents, lines from seller_invoices where organization_id=$1",
        [w.orgA],
      )
    ).rows[0];
    // B2C 1 000 000 × 8 % + B2B (1 000 000 + 4 × 100 000) × 5 % + mise en avant 200 000
    expect(Number(seller.amount_cents)).toBe(80000 + 70000 + 200000);
    const biz = (
      await db.admin.query(
        "select amount_cents, kind, lines from seller_invoices where organization_id=$1",
        [w.orgX],
      )
    ).rows[0];
    expect(biz.kind).toBe("business_service");
    // 5 achats, 3 gratuits (les 3 premiers : 1 000 000, 100 000, 100 000) → base = 2 × 100 000 ; 3 % = 6 000
    expect(Number(biz.amount_cents)).toBe(6000);
    expect(biz.lines).toMatchObject({ purchases: 5, free: 3 });
    const mine = await act(w.u.bizX, "select count(*)::int n from seller_invoices", []);
    expect(mine[0]!.n).toBe(1);
    expect((await db.admin.query("select billed from store_featured")).rows[0].billed).toBe(true);
    expect((await act(w.u.admin, "select billing_generate('2026-11-01') n", [], adm))[0]!.n).toBe(
      0,
    );
  });
  it("gratuité NON renouvelée : un achat B2B du mois suivant (6e au total) est soumis au coût de service", async () => {
    const id = (
      await db.admin.query(
        "insert into orders (buyer_id, store_id, status, total_cents, address, created_at) values ($1,$2,'delivered',100000,'{}','2026-12-05') returning id",
        [w.u.bizX, w.s.a1],
      )
    ).rows[0].id;
    await db.admin.query(
      "insert into quotes (buyer_org_id, store_id, requested_by, requested_lines, status, order_id) values ($1,$2,$3,'[]','accepted',$4)",
      [w.orgX, w.s.a1, w.u.bizX, id],
    );
    await act(w.u.admin, "select billing_generate('2026-12-01') n", [], adm);
    const biz = (
      await db.admin.query(
        "select amount_cents, lines from seller_invoices where organization_id=$1 and period='2026-12-01'",
        [w.orgX],
      )
    ).rows[0];
    expect(Number(biz.amount_cents)).toBe(3000);
    expect(biz.lines).toMatchObject({ purchases: 1, free: 0 });
  });
});
