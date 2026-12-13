import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Barème de livraison : aucun montant par défaut, configuration au back-office, calcul par wilaya et poids. Montants fictifs de test. */
let db: Db;
let w: World;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);
const quote = async (wilaya: string, g: number) =>
  (
    await act<{ f: string | null }>(w.u.buyer1, "select delivery_fee_quote($1,$2)::text f", [
      wilaya,
      g,
    ])
  )[0]!.f;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("frais de livraison", () => {
  it("aucun barème par défaut : pas de montant", async () => {
    expect((await db.admin.query("select count(*)::int n from delivery_zones")).rows[0].n).toBe(0);
    expect(await quote("Alger", 1000)).toBeNull();
  });
  it("seul le back-office configure, avec motif ; tranches sans chevauchement", async () => {
    expect(
      await errorOf(act(w.u.sellerA, "select delivery_zone_upsert('Z1','{Alger}',true,'m')")),
    ).toMatch(/config\.manage/);
    expect(
      await errorOf(act(w.u.admin, "select delivery_zone_upsert('Z1','{Alger}',true,null)")),
    ).toMatch(/Motif/);
    const z = (
      await act(w.u.admin, "select delivery_zone_upsert('Z1','{Alger,Blida}',true,'test') id")
    )[0]!.id as string;
    await act(w.u.admin, "select delivery_band_upsert($1,0,1000,100,'test')", [z]);
    await act(w.u.admin, "select delivery_band_upsert($1,1000,5000,250,'test')", [z]);
    expect(
      await errorOf(act(w.u.admin, "select delivery_band_upsert($1,500,2000,300,'test')", [z])),
    ).toMatch(/chevauchent/);
    expect(await quote("Blida", 500)).toBe("100");
    expect(await quote("Alger", 1000)).toBe("250");
    expect(await quote("Alger", 9000)).toBeNull();
    expect(await quote("Oran", 500)).toBeNull();
  });
  it("une zone désactivée n'est plus utilisée", async () => {
    await act(w.u.admin, "select delivery_zone_upsert('Z1','{Alger,Blida}',false,'test')");
    expect(await quote("Alger", 500)).toBeNull();
  });
});
