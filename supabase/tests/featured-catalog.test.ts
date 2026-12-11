import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Mise en avant : liste publique des boutiques en avant (tri du catalogue). Données fictives. */
let db: Db;
let w: World;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

const ids = async (user: string | null) =>
  (await as(db, user, (q) => q<{ featured_store_ids: string }>("select featured_store_ids()")))
    .map((r) => r.featured_store_ids)
    .sort();

describe("mise en avant dans le catalogue", () => {
  it("anonyme : seules les boutiques actives, validées et en période de mise en avant ; ni prix ni brouillon", async () => {
    const ins = (store: string, from: string, to: string) =>
      db.admin.query(
        "insert into store_featured (store_id, starts_on, ends_on, price_cents, created_by) values ($1, current_date + $2::int, current_date + $3::int, 100, $4)",
        [store, from, to, w.u.admin],
      );
    await ins(w.s.a1, "-1", "30"); // en cours, boutique active
    await ins(w.s.b1, "-30", "-1"); // expirée
    await ins(w.s.a2, "-1", "30"); // boutique brouillon : jamais publique
    expect(await ids(null)).toEqual([w.s.a1]);
    expect(await ids(w.u.buyer1)).toEqual([w.s.a1]);
  });
  it("le vendeur ne peut acheter la mise en avant que pour sa boutique, et seulement si l'option est configurée", async () => {
    const buy = (u: string, s: string) =>
      as(db, u, (q) => q("select store_feature_buy($1, 1)", [s]), { commit: true });
    expect(await errorOf(buy(w.u.sellerB, w.s.a1))).toMatch(/store.manage/);
    expect(await errorOf(buy(w.u.sellerA, w.s.a1))).toMatch(/non configurée/);
  });
});
