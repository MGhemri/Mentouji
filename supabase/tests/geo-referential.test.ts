import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Référentiel des wilayas et chargement des communes (communes fictives de test). */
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

describe("référentiel géographique", () => {
  it("69 wilayas de 01 à 69 (loi 26-06), noms français et arabes renseignés, lisibles publiquement", async () => {
    const rows = await as(db, null, (q) =>
      q<{ code: string; name_ar: string }>("select code, name_ar from wilayas order by code"),
    );
    expect(rows).toHaveLength(69);
    expect(rows[0]!.code).toBe("01");
    expect(rows[68]!.code).toBe("69");
    expect(rows.find((r) => r.code === "59")!.name_ar).toBe("أفلو");
    expect(rows.every((r) => /[؀-ۿ]/.test(r.name_ar))).toBe(true);
    expect(rows.find((r) => r.code === "16")!.name_ar).toBe("الجزائر");
  });
  it("1 541 communes chargées depuis la source ouverte, chacune rattachée à une wilaya, lisibles publiquement", async () => {
    expect((await db.admin.query("select count(*)::int n from communes")).rows[0].n).toBe(1541);
    expect(
      (await db.admin.query("select count(distinct wilaya_code)::int n from communes")).rows[0].n,
    ).toBe(69);
    const pub = await as(db, null, (q) =>
      q<{ n: number }>("select count(*)::int n from communes where name_ar is not null"),
    );
    expect(pub[0]!.n).toBe(1541);
  });
  it("l'import exige config.manage et un motif", async () => {
    const data = JSON.stringify([{ wilaya_code: "15", name_fr: "Commune de test", name_ar: "" }]);
    expect(
      await errorOf(act(w.u.sellerA, "select communes_import($1::jsonb,'m')", [data])),
    ).toMatch(/config\.manage/);
    expect(await errorOf(act(w.u.admin, "select communes_import($1::jsonb,null)", [data]))).toMatch(
      /Motif/,
    );
    expect(
      (
        await act<{ n: number }>(w.u.admin, "select communes_import($1::jsonb,'test') n", [data])
      )[0]!.n,
    ).toBe(1);
    expect((await db.admin.query("select count(*)::int n from communes")).rows[0].n).toBe(1542);
    expect(
      await errorOf(
        act(
          w.u.admin,
          'select communes_import(\'[{"wilaya_code":"99","name_fr":"X"}]\'::jsonb,\'test\')',
        ),
      ),
    ).not.toBe("");
  });
});
