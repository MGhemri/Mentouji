import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Attributs par famille : définis au back-office, valeurs typées par le producteur. Données fictives. */
let db: Db;
let w: World;
let cat: string;
let product: string;
let acidity: string;
let color: string;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);
const define = (
  user: string,
  key: string,
  kind: string,
  options: string[] | null,
  reason: string | null,
) =>
  act(
    user,
    "select category_attribute_upsert($1,$2,'Libellé','تسمية',null,null,$3::attribute_kind,$4::text[],false,1,true,$5) id",
    [cat, key, kind, options, reason],
  );

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  cat = (await act(w.u.admin, "select category_upsert('huile',null,'Huile','زيت',true,'t') id"))[0]!
    .id as string;
  product = (
    await act(w.u.sellerA, "select product_create($1,$2,'Huile',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id as string;
  acidity = (await define(w.u.admin, "acidite", "number", null, "famille huile"))[0]!.id as string;
  color = (await define(w.u.admin, "couleur", "choice", ["verte", "doree"], "famille huile"))[0]!
    .id as string;
});
afterAll(async () => db.drop());

describe("attributs par famille", () => {
  it("la définition exige config.manage et un motif", async () => {
    expect(await errorOf(define(w.u.sellerA, "x1", "text", null, "m"))).toMatch(/config\.manage/);
    expect(await errorOf(define(w.u.admin, "x1", "text", null, null))).toMatch(/Motif/);
    expect(await errorOf(define(w.u.admin, "x1", "choice", ["seul"], "m"))).not.toBe("");
  });
  it("le producteur renseigne des valeurs typées ; vide = effacé", async () => {
    const set = (a: string, v: string, u = w.u.sellerA) =>
      act(u, "select product_attribute_set($1,$2,$3)", [product, a, v]);
    await set(acidity, "0,3");
    await set(color, "doree");
    expect(await errorOf(set(acidity, "beaucoup"))).toMatch(/Nombre/);
    expect(await errorOf(set(color, "rouge"))).toMatch(/Choix/);
    expect(await errorOf(set(color, "verte", w.u.sellerB))).toMatch(/store\.manage/);
    await set(color, "");
    const n = await db.admin.query(
      "select count(*)::int n from product_attribute_values where product_id=$1",
      [product],
    );
    expect(n.rows[0].n).toBe(1);
  });
  it("un attribut d'une autre famille est refusé", async () => {
    const other = (
      await act(w.u.admin, "select category_upsert('miel',null,'Miel','عسل',true,'t') id")
    )[0]!.id as string;
    const foreign = (
      await act(
        w.u.admin,
        "select category_attribute_upsert($1,'floral','F','ف',null,null,'text',null,false,1,true,'m') id",
        [other],
      )
    )[0]!.id as string;
    expect(
      await errorOf(
        act(w.u.sellerA, "select product_attribute_set($1,$2,'x')", [product, foreign]),
      ),
    ).toMatch(/inconnu/);
  });
});
