import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Vérification des labels, badge producteur vérifié, contrôle des photos à l'envoi. Données fictives. */
let db: Db;
let w: World;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);
const prof = async () =>
  (await db.admin.query("select * from store_profiles where store_id=$1", [w.s.a1])).rows[0];

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  await act(w.u.sellerA, "select store_profile_save($1,$2::jsonb,'origine')", [
    w.s.a1,
    JSON.stringify({ labels: ["Bio"] }),
  ]);
});
afterAll(async () => db.drop());

describe("vérification du producteur", () => {
  it("seul le back-office valide les labels et le badge, avec journal", async () => {
    expect(
      await errorOf(act(w.u.sellerA, "select store_verify($1,true,true,null)", [w.s.a1])),
    ).toMatch(/catalog\.moderate/);
    await act(w.u.admin, "select store_verify($1,true,true,'justificatif lu')", [w.s.a1]);
    const p = await prof();
    expect(p.labels_verified).toBe(true);
    expect(p.producer_verified).toBe(true);
    const a = await db.admin.query(
      "select 1 from public.audit_events where action='store.verified' and target_id=$1",
      [w.s.a1],
    );
    expect(a.rowCount).toBe(1);
  });
  it("retirer la vérification exige un motif ; modifier les labels la retire", async () => {
    expect(
      await errorOf(act(w.u.admin, "select store_verify($1,false,true,null)", [w.s.a1])),
    ).toMatch(/Motif/);
    await act(w.u.sellerA, "select store_profile_save($1,$2::jsonb,'origine')", [
      w.s.a1,
      JSON.stringify({ labels: ["Bio", "IGP"] }),
    ]);
    expect((await prof()).labels_verified).toBe(false);
  });
});

describe("photos à l'envoi", () => {
  it("avec le réglage actif, l'envoi exige les photos dont l'étiquette", async () => {
    const cat = (
      await as(db, w.u.admin, (q) => q("select category_upsert('cat',null,'C','ف',true,'t') id"), o)
    )[0]!.id as string;
    const product = (
      await act(w.u.sellerA, "select product_create($1,$2,'Miel',null,null,null,null) id", [
        w.s.a1,
        cat,
      ])
    )[0]!.id as string;
    await act(w.u.sellerA, "select sku_upsert($1,'M1','pot',500,'100000','b2c')", [product]);
    await db.admin.query("update iam_settings set int_value=1 where key='product_photos_enforced'");
    expect(
      await errorOf(act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [product])),
    ).toMatch(/Photos/);
    for (const k of ["main", "label", "extra"])
      await act(
        w.u.sellerA,
        "select product_photo_register($1,$2,$3::photo_kind,'image/jpeg',1000)",
        [product, randomUUID(), k],
      );
    await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [product]);
  });
});
