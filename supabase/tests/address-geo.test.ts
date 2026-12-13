import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Adresses et référentiel géographique : wilaya et commune validées par le serveur, adresses existantes compatibles. Données fictives. */
let db: Db;
let w: World;
const act = (u: string, sql: string, params: unknown[] = []) =>
  as(db, u, (q) => q<Record<string, unknown>>(sql, params), { commit: true });
const commune = async (wilaya: string) =>
  (
    await db.admin.query(
      "select id, name_fr from communes where wilaya_code=$1 order by name_fr limit 1",
      [wilaya],
    )
  ).rows[0] as { id: string; name_fr: string };

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("adresses et référentiel", () => {
  it("libellé de la wilaya 58 tranché : « El Meniaa » ; la 38 reste en arabe « تيسمسيلت »", async () => {
    expect(
      (await db.admin.query("select name_fr from wilayas where code='58'")).rows[0].name_fr,
    ).toBe("El Meniaa");
    expect(
      (await db.admin.query("select name_ar from wilayas where code='38'")).rows[0].name_ar,
    ).toBe("تيسمسيلت");
    expect(
      (await db.admin.query("select name_fr from wilayas where code='34'")).rows[0].name_fr,
    ).toBe("Bordj Bou Arréridj");
  });
  it("intégrité : 69 wilayas, 1 541 communes, aucune wilaya sans commune, aucun nom arabe vide, aucun doublon", async () => {
    const r = (
      await db.admin.query(`select
        (select count(*)::int from wilayas) w,
        (select count(*)::int from communes) c,
        (select count(*)::int from wilayas x where not exists (select 1 from communes y where y.wilaya_code = x.code)) empty_w,
        (select count(*)::int from communes where name_ar is null or btrim(name_ar) = '') no_ar,
        (select count(*)::int from (select 1 from communes group by wilaya_code, lower(name_fr) having count(*) > 1) d) dup`)
    ).rows[0];
    expect(r).toEqual({ w: 69, c: 1541, empty_w: 0, no_ar: 0, dup: 0 });
  });
  it("address_save : wilaya et commune renseignées depuis le référentiel", async () => {
    const c = await commune("16");
    const id = (
      await act(
        w.u.buyer1,
        "select address_save('Maison','Test Fictif','1 rue Fictive','16',$1) id",
        [c.id],
      )
    )[0]!.id as string;
    const a = (
      await db.admin.query("select city, wilaya, commune_id from buyer_addresses where id=$1", [id])
    ).rows[0];
    expect(a).toMatchObject({ city: c.name_fr, wilaya: "Alger", commune_id: c.id });
  });
  it("refuse une wilaya inconnue, une commune d'une autre wilaya, une commune absente", async () => {
    const other = await commune("31");
    expect(
      await errorOf(
        act(w.u.buyer1, "select address_save('M','Test Fictif','1 rue Fictive','99',null)"),
      ),
    ).toMatch(/Wilaya inconnue/);
    expect(
      await errorOf(
        act(w.u.buyer1, "select address_save('M','Test Fictif','1 rue Fictive','16',$1)", [
          other.id,
        ]),
      ),
    ).toMatch(/Commune inconnue/);
    expect(
      await errorOf(
        act(w.u.buyer1, "select address_save('M','Test Fictif','1 rue Fictive','16',null)"),
      ),
    ).toMatch(/Commune obligatoire/);
  });
  it("la saisie libre historique reste possible mais refuse une wilaya inconnue et normalise le libellé", async () => {
    expect(
      await errorOf(
        act(
          w.u.buyer1,
          "select address_upsert('M','Test Fictif','1 rue Fictive','Ville','Nulle part')",
        ),
      ),
    ).toMatch(/Wilaya inconnue/);
    const id = (
      await act(
        w.u.buyer1,
        "select address_upsert('M','Test Fictif','1 rue Fictive','Ville','16') id",
      )
    )[0]!.id as string;
    expect(
      (await db.admin.query("select wilaya, commune_id from buyer_addresses where id=$1", [id]))
        .rows[0],
    ).toEqual({ wilaya: "Alger", commune_id: null });
  });
  it("les adresses des autres comptes restent invisibles", async () => {
    expect(await act(w.u.buyer2, "select id from buyer_addresses")).toHaveLength(0);
  });

  it("origine de la boutique : wilaya et commune du référentiel, profils anciens non bloqués", async () => {
    const save = (patch: object) =>
      act(w.u.sellerA, "select store_profile_save($1,$2::jsonb,'origine')", [
        w.s.a1,
        JSON.stringify(patch),
      ]);
    const c = await commune("15");
    const wilaya = (await db.admin.query("select name_fr from wilayas where code='15'")).rows[0]
      .name_fr as string;
    await save({ wilaya, commune: c.name_fr });
    expect(
      (await db.admin.query("select commune from store_profiles where store_id=$1", [w.s.a1]))
        .rows[0].commune,
    ).toBe(c.name_fr);
    expect(await errorOf(save({ wilaya: "Atlantide" }))).toMatch(/Wilaya inconnue/);
    expect(await errorOf(save({ wilaya, commune: "Commune imaginaire" }))).toMatch(
      /Commune inconnue/,
    );
    const other = await commune("16");
    expect(await errorOf(save({ wilaya, commune: other.name_fr }))).toMatch(/Commune inconnue/);
    // Profil ancien hors référentiel : une autre modification n'est pas bloquée.
    await db.admin.query("alter table store_profiles disable trigger store_profiles_origin_check");
    await db.admin.query(
      "update store_profiles set wilaya='Ancien libellé', commune=null where store_id=$1",
      [w.s.a1],
    );
    await db.admin.query("alter table store_profiles enable trigger store_profiles_origin_check");
    await act(w.u.sellerA, "select store_profile_save($1,$2::jsonb,'identite')", [
      w.s.a1,
      JSON.stringify({ tagline_fr: "Autre champ" }),
    ]);
  });
});
