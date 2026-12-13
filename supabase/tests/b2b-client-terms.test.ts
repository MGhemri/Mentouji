import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Taux B2B par client : administrateur/manager libres, commercial limité à ses dossiers et au plancher du manager, facturation. Taux fictifs de test. */
let db: Db;
let w: World;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);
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
};
const terms = (org: string) =>
  db.admin.query(
    "select service_fee_percent s, b2b_commission_percent c from b2b_client_terms where organization_id=$1",
    [org],
  );

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  await db.admin.query(
    "insert into dossier_assignments (organization_id, user_id) values ($1,$2)",
    [w.orgX, w.u.commercialT1],
  );
});
afterAll(async () => db.drop());

describe("taux B2B par client", () => {
  it("tant que le manager n'a pas fixé de plancher, le commercial ne peut rien régler", async () => {
    expect(
      await errorOf(act(w.u.commercialT1, "select b2b_client_terms_set($1,5,'accord')", [w.orgX])),
    ).toMatch(/Marge minimale non fixée/);
  });
  it("le plancher se fixe avec un motif, par le manager ou l'admin seulement", async () => {
    expect(await errorOf(act(w.u.commercialT1, "select b2b_floors_set(2,2,'x')"))).toMatch(
      /b2b\.terms\.floor/,
    );
    expect(await errorOf(act(w.u.admin, "select b2b_floors_set(2,2,'')", [], adm))).toMatch(
      /Motif/,
    );
    await act(w.u.admin, "select b2b_floors_set(2,3,'plancher de test')", [], adm);
  });
  it("le commercial règle ses clients au-dessus du plancher ; ailleurs ou en dessous, refus", async () => {
    expect(
      await errorOf(
        act(w.u.commercialT1, "select b2b_client_terms_set($1,1.5,'trop bas')", [w.orgX]),
      ),
    ).toMatch(/marge minimale/);
    expect(
      await errorOf(
        act(w.u.commercialT1, "select b2b_client_terms_set($1,5,'autre dossier')", [w.orgY]),
      ),
    ).toMatch(/périmètre/);
    expect(
      await errorOf(act(w.u.commercialT1, "select b2b_client_terms_set($1,5,'')", [w.orgX])),
    ).toMatch(/Motif/);
    await act(w.u.commercialT1, "select b2b_client_terms_set($1,2,'accord client')", [w.orgX]);
    expect((await terms(w.orgX)).rows[0].s).toBe("2");
    expect(
      await errorOf(act(w.u.buyer1, "select b2b_client_terms_set($1,5,'x')", [w.orgX])),
    ).toMatch(/périmètre/);
  });
  it("l'admin règle un producteur sans plancher ; un commercial ne voit pas les taux d'un client non affecté", async () => {
    await act(w.u.admin, "select b2b_client_terms_set($1,1,'accord producteur')", [w.orgA], adm);
    await act(w.u.admin, "select b2b_client_terms_set($1,1,'accord producteur B')", [w.orgB], adm);
    expect((await terms(w.orgA)).rows[0].c).toBe("1");
    const seen = await act(w.u.commercialT1, "select organization_id from b2b_client_terms");
    expect(seen.map((r) => r.organization_id).sort()).toEqual([w.orgA, w.orgX].sort());
  });
  it("la facture mensuelle applique le taux du client à la place du taux général", async () => {
    await act(w.u.admin, "select b2b_client_terms_set($1,3,'accord producteur')", [w.orgA], adm);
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
    await act(w.u.admin, "select billing_generate('2026-11-01') n", [], adm);
    const seller = (
      await db.admin.query("select amount_cents from seller_invoices where organization_id=$1", [
        w.orgA,
      ])
    ).rows[0];
    // B2C 1 000 000 × 8 % + B2B 1 400 000 × 3 % (taux du client, pas 5 %)
    expect(Number(seller.amount_cents)).toBe(80000 + 42000);
    const biz = (
      await db.admin.query("select amount_cents from seller_invoices where organization_id=$1", [
        w.orgX,
      ])
    ).rows[0];
    // base facturée 2 × 100 000, taux du client 2 % (pas 3 %)
    expect(Number(biz.amount_cents)).toBe(4000);
  });
  it("effacer le taux client (null) revient au taux général", async () => {
    await act(
      w.u.admin,
      "select b2b_client_terms_set($1,null,'retour au taux général')",
      [w.orgA],
      adm,
    );
    expect((await terms(w.orgA)).rows[0].c).toBeNull();
  });
});
