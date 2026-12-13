import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Photos produit : enregistrement avant envoi, droits par boutique, minimum dont l'étiquette. Données fictives. */
let db: Db;
let w: World;
let product: string;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);
const reg = (user: string, kind: string, size = 1000) =>
  act(user, "select product_photo_register($1,$2,$3::photo_kind,'image/jpeg',$4) id", [
    product,
    randomUUID(),
    kind,
    size,
  ]);
const ok = async () =>
  (await act<{ ok: boolean }>(w.u.sellerA, "select product_photos_ok($1) ok", [product]))[0]!.ok;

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

describe("photos produit", () => {
  it("l'identifiant peut être attribué par le serveur (clients mobiles)", async () => {
    const r = await act<{ id: string }>(
      w.u.sellerA,
      "select product_photo_register($1,null,'extra'::photo_kind,'image/jpeg',500) id",
      [product],
    );
    expect(r[0]!.id).toMatch(/^[0-9a-f-]{36}$/);
    await act(w.u.sellerA, "select product_photo_remove($1)", [r[0]!.id]);
  });
  it("le minimum exige trois photos dont l'étiquette", async () => {
    expect(await ok()).toBe(false);
    await reg(w.u.sellerA, "main");
    await reg(w.u.sellerA, "extra");
    expect(await ok()).toBe(false);
    await reg(w.u.sellerA, "extra");
    expect(await ok()).toBe(false);
    await reg(w.u.sellerA, "label");
    expect(await ok()).toBe(true);
  });
  it("remplacer l'étiquette ou la photo principale n'en garde qu'une", async () => {
    await reg(w.u.sellerA, "label");
    const n = await db.admin.query(
      "select count(*)::int n from product_photos where product_id=$1 and kind='label'",
      [product],
    );
    expect(n.rows[0].n).toBe(1);
  });
  it("une autre boutique ne peut ni ajouter ni retirer ; taille bornée", async () => {
    expect(await errorOf(reg(w.u.sellerB, "extra"))).toMatch(/store\.manage/);
    const id = (
      await db.admin.query("select id from product_photos where product_id=$1 limit 1", [product])
    ).rows[0].id;
    expect(await errorOf(act(w.u.sellerB, "select product_photo_remove($1)", [id]))).toMatch(
      /store\.manage/,
    );
    expect(await errorOf(reg(w.u.sellerA, "extra", 99_000_000))).toMatch(/volumineuse/);
    await act(w.u.sellerA, "select product_photo_remove($1)", [id]);
  });
});
