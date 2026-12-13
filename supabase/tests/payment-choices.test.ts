import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Modes de paiement du producteur : trois cases (livraison, carte CIB/Edahabia, BaridiMob), boutique et produit, modifiables. */
let db: Db;
let w: World;
let product: string;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);
const rows = async (sql: string, p: unknown[]) =>
  (await db.admin.query(sql, p)).rows.map((r) => `${r.method}:${r.enabled}`).sort();

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (
    await as(db, w.u.admin, (q) => q("select category_upsert('cat',null,'C','ف',true,'t') id"), {
      commit: true,
      aal: "aal2",
    })
  )[0]!.id as string;
  product = (
    await act(w.u.sellerA, "select product_create($1,$2,'Produit',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id as string;
});
afterAll(async () => db.drop());

describe("choix de paiement du producteur", () => {
  it("la boutique coche les trois cases ; la carte active CIB et Edahabia ensemble ; le virement reste désactivé", async () => {
    await act(w.u.sellerA, "select store_payment_choices_set($1,true,true,false)", [w.s.a1]);
    expect(
      await rows("select method, enabled from store_payment_methods where store_id=$1", [w.s.a1]),
    ).toEqual([
      "baridimob:false",
      "card_cib:true",
      "card_edahabia:true",
      "cod:true",
      "transfer:false",
    ]);
    await act(w.u.sellerA, "select store_payment_choices_set($1,false,false,true)", [w.s.a1]);
    expect(
      await rows("select method, enabled from store_payment_methods where store_id=$1", [w.s.a1]),
    ).toEqual([
      "baridimob:true",
      "card_cib:false",
      "card_edahabia:false",
      "cod:false",
      "transfer:false",
    ]);
  });
  it("au moins un mode est exigé et un autre vendeur est refusé", async () => {
    expect(
      await errorOf(
        act(w.u.sellerA, "select store_payment_choices_set($1,false,false,false)", [w.s.a1]),
      ),
    ).toMatch(/Au moins un/);
    expect(
      await denied(
        act(w.u.sellerB, "select store_payment_choices_set($1,true,true,true)", [w.s.a1]),
      ),
    ).toBe(true);
  });
  it("le produit remplace la boutique, puis revient au défaut de la boutique (réversible)", async () => {
    await act(w.u.sellerA, "select product_payment_choices_set($1,false,true,false,false)", [
      product,
    ]);
    expect(
      await rows("select method, enabled from product_payment_methods where product_id=$1", [
        product,
      ]),
    ).toEqual([
      "baridimob:false",
      "card_cib:false",
      "card_edahabia:false",
      "cod:true",
      "transfer:false",
    ]);
    await act(w.u.sellerA, "select product_payment_choices_set($1,true,false,false,false)", [
      product,
    ]);
    expect(
      await rows("select method, enabled from product_payment_methods where product_id=$1", [
        product,
      ]),
    ).toEqual([]);
    expect(
      await denied(
        act(w.u.sellerB, "select product_payment_choices_set($1,true,false,false,false)", [
          product,
        ]),
      ),
    ).toBe(true);
  });
  it("le virement ne peut plus être activé et n'est jamais accepté", async () => {
    expect(
      await errorOf(
        act(w.u.sellerA, "select store_payment_method_set($1,'transfer',true)", [w.s.a1]),
      ),
    ).toMatch(/retiré/);
    await db.admin.query(
      "insert into store_payment_methods (store_id, method, enabled) values ($1,'transfer',true) on conflict (store_id, method) do update set enabled=true",
      [w.s.a1],
    );
    expect(
      (await db.admin.query("select iam.method_allowed($1,$2,'transfer') ok", [product, w.s.a1]))
        .rows[0].ok,
    ).toBe(false);
  });
});
