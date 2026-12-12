import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Boutique virtuelle : profil enregistré par volets, contact privé, labels non vérifiés par défaut. Données fictives. */
let db: Db;
let w: World;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("profil de la boutique", () => {
  it("chaque volet n'écrit que ses champs et marque l'étape faite", async () => {
    await act(w.u.sellerA, "select store_profile_save($1,$2::jsonb,'identite')", [
      w.s.a1,
      JSON.stringify({ tagline_fr: "Huile de Kabylie", story_fr: "Trois générations d'oliviers." }),
    ]);
    await act(w.u.sellerA, "select store_profile_save($1,$2::jsonb,'origine')", [
      w.s.a1,
      JSON.stringify({ wilaya: "Tizi Ouzou", organic: true, labels: ["Bio"] }),
    ]);
    const r = (await db.admin.query("select * from store_profiles where store_id=$1", [w.s.a1]))
      .rows[0];
    expect(r.tagline_fr).toBe("Huile de Kabylie");
    expect(r.wilaya).toBe("Tizi Ouzou");
    expect(r.organic).toBe(true);
    expect(r.labels).toEqual(["Bio"]);
    expect(r.labels_verified).toBe(false);
    expect(r.steps_done).toEqual(["identite", "origine"]);
  });
  it("champ inconnu, autre vendeur et valeurs hors limites refusés", async () => {
    expect(
      await errorOf(
        act(w.u.sellerA, "select store_profile_save($1,'{\"role\":\"x\"}'::jsonb,'x')", [w.s.a1]),
      ),
    ).toMatch(/inconnu/);
    expect(
      await denied(
        act(w.u.sellerB, "select store_profile_save($1,'{\"wilaya\":\"X\"}'::jsonb,'x')", [w.s.a1]),
      ),
    ).toBe(true);
    expect(
      await errorOf(
        act(w.u.sellerA, "select store_profile_save($1,'{\"lead_time_days\":999}'::jsonb,'x')", [
          w.s.a1,
        ]),
      ),
    ).not.toBe("");
  });
  it("le téléphone est privé : visible des membres, jamais d'un anonyme", async () => {
    await act(w.u.sellerA, "select store_phone_set($1,'+213 555 12 34 56')", [w.s.a1]);
    expect(
      await act(w.u.sellerA, "select phone from store_private where store_id=$1", [w.s.a1]),
    ).toHaveLength(1);
    expect(
      await act(w.u.sellerB, "select phone from store_private where store_id=$1", [w.s.a1]),
    ).toHaveLength(0);
    expect(await errorOf(act(w.u.sellerA, "select store_phone_set($1,'abc')", [w.s.a1]))).not.toBe(
      "",
    );
    expect(
      await denied(act(w.u.sellerB, "select store_phone_set($1,'0555123456')", [w.s.a1])),
    ).toBe(true);
  });
  it("modifier les labels remet la vérification à zéro", async () => {
    await db.admin.query("update store_profiles set labels_verified=true where store_id=$1", [
      w.s.a1,
    ]);
    await act(
      w.u.sellerA,
      'select store_profile_save($1,\'{"labels":["Bio","IGP"]}\'::jsonb,\'labels\')',
      [w.s.a1],
    );
    expect(
      (
        await db.admin.query("select labels_verified from store_profiles where store_id=$1", [
          w.s.a1,
        ])
      ).rows[0].labels_verified,
    ).toBe(false);
  });
});
