import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Informations de l'éditeur (administration seule, audit) et modes de paiement par boutique. Données fictives. */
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

describe("informations de l'éditeur", () => {
  it("aucune valeur en dur : tous les champs démarrent vides", async () => {
    const r = await db.admin.query("select key from publisher_info where value <> ''");
    expect(r.rows).toHaveLength(0);
  });
  it("réservé à l'administration, motif obligatoire, TVA validée, modification auditée", async () => {
    expect(
      await errorOf(act(w.u.sellerA, "select publisher_set('rc','123','x')", [], adm)),
    ).toMatch(/Permission/);
    expect(await errorOf(act(w.u.admin, "select publisher_set('rc','123',' ')", [], adm))).toMatch(
      /Motif/,
    );
    expect(
      await errorOf(act(w.u.admin, "select publisher_set('vat_rate','abc','m')", [], adm)),
    ).toMatch(/TVA/);
    expect(
      await errorOf(act(w.u.admin, "select publisher_set('vat_rate','150','m')", [], adm)),
    ).toMatch(/TVA/);
    await act(
      w.u.admin,
      "select publisher_set('legal_name','EURL Pandora Box','création')",
      [],
      adm,
    );
    await act(w.u.admin, "select publisher_set('vat_rate','19','régime')", [], adm);
    expect(
      (await db.admin.query("select value from publisher_info where key='legal_name'")).rows[0]
        .value,
    ).toBe("EURL Pandora Box");
    const a = await db.admin.query(
      "select details from audit_events where action='publisher.updated' and details->>'key'='legal_name'",
    );
    expect(a.rows[0].details.new).toBe("EURL Pandora Box");
  });
});

describe("modes de paiement par boutique", () => {
  it("le vendeur de la boutique choisit ses modes ; un autre vendeur est refusé ; aucun encaissement réel", async () => {
    await act(w.u.sellerA, "select store_payment_method_set($1,'cod',true)", [w.s.a1]);
    await act(w.u.sellerA, "select store_payment_method_set($1,'baridimob',true)", [w.s.a1]);
    await act(w.u.sellerA, "select store_payment_method_set($1,'cod',false)", [w.s.a1]);
    expect(
      await errorOf(
        act(w.u.sellerB, "select store_payment_method_set($1,'transfer',true)", [w.s.a1]),
      ),
    ).toMatch(/store.manage/);
    const r = await db.admin.query(
      "select method, enabled from store_payment_methods where store_id=$1 order by method",
      [w.s.a1],
    );
    expect(r.rows).toEqual([
      { method: "cod", enabled: false },
      { method: "baridimob", enabled: true },
    ]);
  });
});
