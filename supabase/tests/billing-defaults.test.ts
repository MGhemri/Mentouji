import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Valeurs de facturation décidées par le propriétaire : proposées en brouillon, jamais actives d'office. Données fictives. */
let db: Db;
let w: World;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("valeurs de facturation par défaut", () => {
  it("8 % sur le livré, 15 jours, tolérance 7 jours : brouillon unique, réservé à l'administration, activation par un second administrateur", async () => {
    expect(
      await errorOf(act(w.u.sellerA, "select config_propose_billing_defaults()", [], adm)),
    ).toMatch(/Permission/);
    expect(
      (await act(w.u.admin, "select config_propose_billing_defaults() n", [], adm))[0]!.n,
    ).toBe(1);
    expect(
      (await act(w.u.admin, "select config_propose_billing_defaults() n", [], adm))[0]!.n,
    ).toBe(0);
    const r = (
      await db.admin.query(
        "select status, params from config_rule_versions where rule_key='billing.seller'",
      )
    ).rows[0];
    expect(r.status).toBe("draft");
    expect(r.params).toMatchObject({
      commission_percent: 8,
      monthly_fee_cents: 0,
      due_days: 15,
      suspend_after_days: 7,
    });
    await act(w.u.admin, "select config_set_status('billing.seller',1,'validated','t')", [], adm);
    await act(w.u.admin2, "select config_set_status('billing.seller',1,'active','t')", [], adm);
    expect(
      await errorOf(act(w.u.admin, "select billing_generate('2026-11-01')", [], adm)),
    ).toBe("");
  });
});
