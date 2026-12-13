import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Appels d'offres B2B : drapeau, publication par l'organisation, réponses privées par boutique, attribution unique. Données fictives. */
let db: Db;
let w: World;
let rfq: string;
let response: string;
const adm = { commit: true, aal: "aal2" } as const;
const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<Record<string, string>>(sql, params), opts);
const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
const publish = (u: string, org: string, days = 7) =>
  act(u, "select rfq_publish($1,'Huile d''olive en vrac','Acidité faible',500,'litre',$2) id", [
    org,
    inDays(days),
  ]);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("appel d'offres", () => {
  it("désactivé par défaut, puis réservé à l'organisation professionnelle validée", async () => {
    expect(await errorOf(publish(w.u.bizX, w.orgX))).toMatch(/non activés/);
    await act(
      w.u.admin,
      "select set_feature_flag('business.rfq', true, null, null, 'pilote de test')",
      [],
      adm,
    );
    expect(await errorOf(publish(w.u.bizY, w.orgX))).toMatch(/quote\.request/);
    expect(await errorOf(publish(w.u.buyer1, w.orgX))).toMatch(/quote\.request/);
    expect(await errorOf(publish(w.u.bizX, w.orgX, -1))).toMatch(/Échéance/);
    rfq = (await publish(w.u.bizX, w.orgX))[0]!.id!;
  });
  it("visible des vendeurs tant qu'il est ouvert, pas d'un simple acheteur", async () => {
    expect((await act(w.u.sellerA, "select id from rfqs")).length).toBe(1);
    expect((await act(w.u.bizX, "select id from rfqs")).length).toBe(1);
    expect((await act(w.u.buyer1, "select id from rfqs")).length).toBe(0);
  });
  it("chaque boutique répond une fois (modifiable) ; les concurrents ne voient pas les offres", async () => {
    response = (
      await act(w.u.sellerA, "select rfq_respond($1,$2,52000,5,'Livraison incluse') id", [
        rfq,
        w.s.a1,
      ])
    )[0]!.id!;
    await act(w.u.sellerA, "select rfq_respond($1,$2,50000,4,'Prix revu')", [rfq, w.s.a1]);
    await act(w.u.sellerB, "select rfq_respond($1,$2,51000,6,null)", [rfq, w.s.b1]);
    expect(
      (await db.admin.query("select count(*)::int n from rfq_responses where rfq_id=$1", [rfq]))
        .rows[0].n,
    ).toBe(2);
    expect((await act(w.u.sellerA, "select id from rfq_responses")).length).toBe(1);
    expect((await act(w.u.sellerB, "select id from rfq_responses")).length).toBe(1);
    expect((await act(w.u.bizX, "select id from rfq_responses")).length).toBe(2);
    expect(
      await errorOf(act(w.u.sellerB, "select rfq_respond($1,$2,1000,1,null)", [rfq, w.s.a1])),
    ).toMatch(/quote\.respond/);
    expect(
      await errorOf(act(w.u.sellerA, "select rfq_respond($1,$2,0,1,null)", [rfq, w.s.a1])),
    ).not.toBe("");
  });
  it("seul l'acheteur attribue, une fois, à une réponse de cet appel d'offres", async () => {
    expect(await errorOf(act(w.u.sellerA, "select rfq_award($1,$2)", [rfq, response]))).toMatch(
      /quote\.request/,
    );
    expect(await errorOf(act(w.u.bizX, "select rfq_award($1,$2)", [rfq, rfq]))).toMatch(/inconnue/);
    await act(w.u.bizX, "select rfq_award($1,$2)", [rfq, response]);
    expect(await errorOf(act(w.u.bizX, "select rfq_close($1)", [rfq]))).toMatch(/déjà clos/);
    expect(
      await errorOf(act(w.u.sellerB, "select rfq_respond($1,$2,1000,1,null)", [rfq, w.s.b1])),
    ).toMatch(/clos/);
  });
});
