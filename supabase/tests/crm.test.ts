import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** CRM commercial : cloisonnement par commercial, réaffectation par le manager, notes immuables. Données fictives. */
let db: Db;
let w: World;
let c1: string;
let c2: string;
let prospect: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  c1 = await mkUser(db, "commercial1");
  c2 = await mkUser(db, "commercial2");
  for (const c of [c1, c2])
    await act(w.u.admin, "select grant_role($1,'COMMERCIAL','global',null,'t')", [c], adm);
});
afterAll(async () => db.drop());

describe("CRM", () => {
  it("un commercial crée un prospect ; un acheteur ne le peut pas", async () => {
    prospect = (
      await act(c1, "select crm_prospect_add('Coopérative Test','seller','16','à rappeler') id")
    )[0]!.id!;
    expect(
      await errorOf(act(w.u.buyer1, "select crm_prospect_add('X Test','seller',null,null)")),
    ).toMatch(/Droit requis/);
  });
  it("cloisonnement : l'autre commercial ne voit ni ne modifie ; le manager voit tout", async () => {
    expect(await act(c2, "select id from crm_prospects")).toHaveLength(0);
    expect(await errorOf(act(c2, "select crm_prospect_move($1,'contacted')", [prospect]))).toMatch(
      /introuvable/,
    );
    expect((await act(w.u.admin, "select id from crm_prospects")).length).toBe(1);
  });
  it("avancement et notes, journalisés ; les notes sont immuables", async () => {
    await act(c1, "select crm_prospect_move($1,'contacted')", [prospect]);
    await act(c1, "select crm_note_add($1,'Premier appel fait')", [prospect]);
    expect((await act(c1, "select stage from crm_prospects"))[0]!.stage).toBe("contacted");
    const n = await db.admin.query(
      "select count(*)::int c from audit_events where action in ('crm.prospect_added','crm.prospect_moved')",
    );
    expect(n.rows[0].c).toBe(2);
    await expect(db.admin.query("update crm_notes set body='x'")).rejects.toThrow();
  });
  it("réaffectation : manager/admin seulement, avec motif, vers un commercial", async () => {
    expect(
      await errorOf(act(c1, "select crm_prospect_assign($1,$2,'test motif')", [prospect, c2])),
    ).toMatch(/Droit requis/);
    expect(
      await errorOf(act(w.u.admin, "select crm_prospect_assign($1,$2,'')", [prospect, c2], adm)),
    ).toMatch(/Motif/);
    expect(
      await errorOf(
        act(
          w.u.admin,
          "select crm_prospect_assign($1,$2,'test motif')",
          [prospect, w.u.buyer1],
          adm,
        ),
      ),
    ).toMatch(/commercial/);
    await act(w.u.admin, "select crm_prospect_assign($1,$2,'équilibrage')", [prospect, c2], adm);
    expect(await act(c1, "select id from crm_prospects")).toHaveLength(0);
    expect(await act(c2, "select id from crm_prospects")).toHaveLength(1);
  });
});
