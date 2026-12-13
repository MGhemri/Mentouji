import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, mkMember, mkOrg, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Incidents de livraison : signalement par le prestataire ou l'acheteur, résolution par l'administration. Données fictives. */
let db: Db;
let w: World;
let shipment: string;
let op1: string;
let op2: string;
let incident: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const orgL = await mkOrg(db, "LOGISTICS", "Prestataire fictif 1", w.t1);
  const orgL2 = await mkOrg(db, "LOGISTICS", "Prestataire fictif 2", w.t2);
  op1 = await mkUser(db, "incop1");
  op2 = await mkUser(db, "incop2");
  await mkMember(db, op1, orgL);
  await mkMember(db, op2, orgL2);
  await act(
    w.u.admin,
    "select grant_role($1,'LOGISTICS_OPERATOR','organization',$2,'t')",
    [op1, orgL],
    adm,
  );
  await act(
    w.u.admin,
    "select grant_role($1,'LOGISTICS_OPERATOR','organization',$2,'t')",
    [op2, orgL2],
    adm,
  );
  const provider = (
    await act(w.u.admin, "select logistics_upsert_provider($1,'P1','active','t') id", [orgL], adm)
  )[0]!.id!;
  const order = (
    await db.admin.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,'preparing',1000,'{}') returning id",
      [w.u.buyer1, w.s.a1],
    )
  ).rows[0].id as string;
  shipment = (
    await act(w.u.admin, "select shipment_assign($1,$2,'t') id", [order, provider], adm)
  )[0]!.id!;
});
afterAll(async () => db.drop());

describe("incidents de livraison", () => {
  it("le prestataire et l'acheteur signalent ; un tiers ne le peut pas", async () => {
    incident = (
      await act(
        op1,
        "select shipment_incident_report($1,'recipient_absent','Personne à l''adresse') id",
        [shipment],
      )
    )[0]!.id!;
    await act(w.u.buyer1, "select shipment_incident_report($1,'delayed','Retard de trois jours')", [
      shipment,
    ]);
    expect(
      await errorOf(act(op2, "select shipment_incident_report($1,'damaged','x y z')", [shipment])),
    ).toMatch(/Droit requis/);
    expect(
      await errorOf(
        act(w.u.buyer2, "select shipment_incident_report($1,'damaged','x y z')", [shipment]),
      ),
    ).toMatch(/Droit requis/);
    expect(
      await errorOf(act(op1, "select shipment_incident_report($1,'other','ab')", [shipment])),
    ).not.toBe("");
  });
  it("visible par l'acheteur et le prestataire de l'expédition seulement", async () => {
    const seen = async (u: string) => (await act(u, "select id from shipment_incidents")).length;
    expect(await seen(w.u.buyer1)).toBe(2);
    expect(await seen(op1)).toBe(2);
    expect(await seen(op2)).toBe(0);
    expect(await seen(w.u.buyer2)).toBe(0);
  });
  it("seule l'administration logistique résout, avec une résolution, une seule fois", async () => {
    expect(
      await errorOf(act(op1, "select shipment_incident_resolve($1,'fait')", [incident])),
    ).toMatch(/logistics\.configure/);
    expect(
      await errorOf(act(w.u.admin, "select shipment_incident_resolve($1,'')", [incident], adm)),
    ).toMatch(/Résolution/);
    await act(
      w.u.admin,
      "select shipment_incident_resolve($1,'Nouvelle tentative planifiée')",
      [incident],
      adm,
    );
    expect(
      await errorOf(
        act(w.u.admin, "select shipment_incident_resolve($1,'encore')", [incident], adm),
      ),
    ).toMatch(/déjà/);
    const row = (
      await db.admin.query("select status from shipment_incidents where id=$1", [incident])
    ).rows[0];
    expect(row.status).toBe("resolved");
  });
});
