import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Facturation mensuelle vendeur : contrat, émission idempotente, mentions figées, suspension à l'impayé, réactivation. Données fictives. */
let db: Db;
let w: World;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);
const orgStatus = async (id: string) =>
  (await db.admin.query("select status from organizations where id=$1", [id])).rows[0].status;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("facturation vendeur", () => {
  it("sans règle configurée, aucune facture ; réservé à l'administration", async () => {
    expect(
      await errorOf(act(w.u.sellerA, "select billing_generate('2026-11-01')", [], adm)),
    ).toMatch(/Permission/);
    expect(await errorOf(act(w.u.admin, "select billing_generate('2026-11-01')", [], adm))).toMatch(
      /non configurée/,
    );
  });
  it("règle active + contrat : facture du mois avec mentions figées, TVA, commission ; idempotente", async () => {
    const v = (
      await act(
        w.u.admin,
        `select config_create_draft('billing.seller','global',null,0,'2026-01-01',null,'{"monthly_fee_cents":500000,"commission_percent":2,"due_days":10,"suspend_after_days":5}','test') v`,
        [],
        adm,
      )
    )[0]!.v;
    await act(w.u.admin, "select config_set_status('billing.seller',$1,'validated','t')", [v], adm);
    await act(w.u.admin2, "select config_set_status('billing.seller',$1,'active','t')", [v], adm);
    await act(w.u.admin, "select publisher_set('legal_name','EURL Pandora Box','t')", [], adm);
    await act(w.u.admin, "select publisher_set('vat_rate','19','t')", [], adm);
    expect(
      await errorOf(
        act(w.u.sellerA, "select seller_contract_set($1,'C-1','2026-10-01',true)", [w.orgA], adm),
      ),
    ).toMatch(/Permission/);
    await act(w.u.admin, "select seller_contract_set($1,'C-A','2026-10-01',true)", [w.orgA], adm);
    await db.admin.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address, created_at) values ($1,$2,'delivered',1000000,'{}','2026-11-10')",
      [w.u.buyer1, w.s.a1],
    );
    expect((await act(w.u.admin, "select billing_generate('2026-11-01') n", [], adm))[0]!.n).toBe(
      1,
    );
    expect((await act(w.u.admin, "select billing_generate('2026-11-01') n", [], adm))[0]!.n).toBe(
      0,
    );
    const i = (
      await db.admin.query("select * from seller_invoices where organization_id=$1", [w.orgA])
    ).rows[0];
    expect(Number(i.amount_cents)).toBe(500000 + 20000);
    expect(Number(i.vat_cents)).toBe(Math.floor(520000 * 0.19));
    expect(i.publisher.legal_name).toBe("EURL Pandora Box");
    expect(i.number).toBe("MJ-202611-0001");
    const mine = await act(w.u.sellerA, "select count(*)::int n from seller_invoices", []);
    expect(mine[0]!.n).toBe(1);
    const other = await act(w.u.sellerB, "select count(*)::int n from seller_invoices", []);
    expect(other[0]!.n).toBe(0);
  });
  it("impayée au-delà du délai : compte suspendu ; paiement enregistré : compte réactivé", async () => {
    expect(await orgStatus(w.orgA)).toBe("validated");
    expect((await act(w.u.admin, "select billing_enforce() n", [], adm))[0]!.n).toBe(0);
    await db.admin.query("update seller_invoices set due_at = now() - interval '6 days'");
    // Relance seulement mise en file : tant qu'elle n'est pas envoyée, aucune suspension (issue #13, point 09).
    expect((await act(w.u.admin, "select billing_enforce() n", [], adm))[0]!.n).toBe(0);
    expect(await orgStatus(w.orgA)).toBe("validated");
    const st = await db.admin.query("select reminder_status, reminded_at from seller_invoices");
    expect(st.rows[0]).toMatchObject({ reminder_status: "queued", reminded_at: null });
    await db.admin.query(
      "update iam_settings set int_value=1 where key='notifications_test_channel'",
    );
    expect((await db.admin.query("select notification_dispatch_test(10) n")).rows[0].n).toBe(1);
    expect(
      (await db.admin.query("select reminder_status from seller_invoices")).rows[0].reminder_status,
    ).toBe("sent");
    expect((await act(w.u.admin, "select billing_enforce() n", [], adm))[0]!.n).toBe(1);
    expect(await orgStatus(w.orgA)).toBe("suspended");
    const out = await db.admin.query(
      "select count(*)::int n from outbox_events where topic='billing.reminder'",
    );
    expect(out.rows[0].n).toBe(1);
    const id = (await db.admin.query("select id from seller_invoices")).rows[0].id;
    expect(await errorOf(act(w.u.admin, "select invoice_mark_paid($1,' ')", [id], adm))).toMatch(
      /Motif/,
    );
    await act(w.u.admin, "select invoice_mark_paid($1,'virement reçu')", [id], adm);
    expect(await orgStatus(w.orgA)).toBe("validated");
    expect(
      await errorOf(act(w.u.admin, "select invoice_mark_paid($1,'encore')", [id], adm)),
    ).toMatch(/déjà/);
  });
});
