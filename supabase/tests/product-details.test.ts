import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Fiche produit en volets : enregistrement partiel, valeurs bornées, droits par boutique. Données fictives. */
let db: Db;
let w: World;
let product: string;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);
const save = (user: string, patch: object, step = "x") =>
  act(user, "select product_details_save($1,$2::jsonb,$3)", [product, JSON.stringify(patch), step]);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (
    await as(db, w.u.admin, (q) => q("select category_upsert('cat',null,'C','ف',true,'t') id"), o)
  )[0]!.id as string;
  product = (
    await act(w.u.sellerA, "select product_create($1,$2,'Miel',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id as string;
});
afterAll(async () => db.drop());

const row = async () =>
  (await db.admin.query("select * from product_details where product_id=$1", [product])).rows[0];

describe("détails du produit", () => {
  it("chaque volet n'écrit que ses champs ; les champs vides héritent de la boutique (null)", async () => {
    await save(
      w.u.sellerA,
      { tagline_fr: "Miel de montagne", variety: "Jujubier", allergens_none: true },
      "identite",
    );
    await save(
      w.u.sellerA,
      { availability: "seasonal", season_from: "2026-09-01", season_to: "2026-11-30", moq: 6 },
      "vente",
    );
    const r = await row();
    expect(r.tagline_fr).toBe("Miel de montagne");
    expect(r.variety).toBe("Jujubier");
    expect(r.know_how_fr).toBeNull();
    expect(r.origin_place).toBeNull();
    expect(r.allergens_none).toBe(true);
    expect(r.availability).toBe("seasonal");
    expect(r.moq).toBe(6);
    expect(r.steps_done).toEqual(["identite", "vente"]);
  });
  it("un champ vide remet l'héritage ; allergènes en liste ; colis", async () => {
    await save(w.u.sellerA, { know_how_fr: "Récolte à la main" });
    await save(w.u.sellerA, { know_how_fr: "  " });
    await save(w.u.sellerA, {
      allergens: ["gluten", "arachides"],
      allergens_none: false,
      fragile: true,
      pack_weight_g: 1200,
    });
    const r = await row();
    expect(r.know_how_fr).toBeNull();
    expect(r.allergens).toEqual(["gluten", "arachides"]);
    expect(r.fragile).toBe(true);
    expect(r.pack_weight_g).toBe(1200);
  });
  it("valeurs hors bornes, champ inconnu, dates inversées et autre vendeur refusés", async () => {
    expect(await errorOf(save(w.u.sellerA, { moq: 0 }))).not.toBe("");
    expect(await errorOf(save(w.u.sellerA, { availability: "autre" }))).not.toBe("");
    expect(await errorOf(save(w.u.sellerA, { status: "active" }))).toMatch(/inconnu/);
    expect(
      await errorOf(save(w.u.sellerA, { season_from: "2026-12-01", season_to: "2026-01-01" })),
    ).not.toBe("");
    expect(await denied(save(w.u.sellerB, { tagline_fr: "x" }))).toBe(true);
  });
});
