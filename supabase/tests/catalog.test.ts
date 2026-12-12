import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { as, denied, errorOf, extraClient, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Catalogue (modération, visibilité B2C/B2B) et stock (T03 : dernier article, réservation atomique). Données fictives. */
let db: Db;
let w: World;
let category: string;
let product: string;
let sku: string;
const pool: pg.Client[] = [];
const buyers: string[] = [];
const adm = { commit: true, aal: "aal2" } as const;
const one = async <T>(p: Promise<T[]>) => (await p)[0]!;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  for (let i = 0; i < 16; i++) {
    pool.push(await extraClient(db));
    buyers.push(await mkUser(db, `acheteur${i}`));
  }
  category = (
    await one(
      as(
        db,
        w.u.admin,
        (q) =>
          q<{ id: string }>("select category_upsert('miel',null,'Miel','عسل',true,'création') id"),
        adm,
      ),
    )
  ).id;
});
afterAll(async () => {
  await Promise.all(pool.map((c) => c.end()));
  await db.drop();
});

const act = (u: string, sql: string, params: unknown[] = [], opts: object = { commit: true }) =>
  as(db, u, (q) => q<{ id: string; v: number }>(sql, params), opts);

describe("catalogue : création, modération, visibilité", () => {
  it("seul l'administrateur gère les catégories ; une catégorie inactive est invisible au public", async () => {
    expect(
      await denied(act(w.u.sellerA, "select category_upsert('x',null,'X','س',true,'t')")),
    ).toBe(true);
    await act(
      w.u.admin,
      "select category_upsert('epices',null,'Épices','توابل',false,'brouillon')",
      [],
      adm,
    );
    const seen = await as(db, null, (q) => q<{ slug: string }>("select slug from categories"));
    expect(seen.map((r) => r.slug)).toEqual(["miel"]);
  });
  it("le vendeur crée un produit et un SKU dans sa boutique, pas dans celle d'un autre ; catégorie inactive refusée", async () => {
    product = (
      await one(
        act(
          w.u.sellerA,
          "select product_create($1,$2,'Miel de montagne','عسل جبلي','Miel local',null,'Kabylie') id",
          [w.s.a1, category],
        ),
      )
    ).id;
    expect(
      await denied(
        act(w.u.sellerA, "select product_create($1,$2,'x',null,null,null,null)", [
          w.s.b1,
          category,
        ]),
      ),
    ).toBe(true);
    const inactive = (await db.admin.query("select id from categories where slug='epices'")).rows[0]
      .id;
    expect(
      await errorOf(
        act(w.u.sellerA, "select product_create($1,$2,'x',null,null,null,null)", [
          w.s.a1,
          inactive,
        ]),
      ),
    ).toMatch(/Catégorie/);
    sku = (
      await one(
        act(w.u.sellerA, "select sku_upsert($1,'MIEL-500','pot',500,150000,'both') id", [product]),
      )
    ).id;
    expect(
      await denied(act(w.u.sellerB, "select sku_upsert($1,'Z','pot',1,1,'b2c')", [product])),
    ).toBe(true);
  });
  it("brouillon invisible au public ; soumission puis modération avec motif ; T02 : vendeur non validé ne soumet pas", async () => {
    expect(
      await as(db, w.u.buyer1, (q) => q("select id from products where id=$1", [product])),
    ).toHaveLength(0);
    await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [product]);
    expect(
      await as(db, w.u.buyer1, (q) => q("select id from products where id=$1", [product])),
    ).toHaveLength(0);
    expect(
      await denied(act(w.u.sellerA, "select product_set_status($1,'active','ok')", [product])),
    ).toBe(true);
    expect(
      await denied(act(w.u.admin, "select product_set_status($1,'active','')", [product], adm)),
    ).toBe(true);
    await act(w.u.admin, "select product_set_status($1,'active','conforme')", [product], adm);
    expect(
      await as(db, w.u.buyer1, (q) => q("select id from products where id=$1", [product])),
    ).toHaveLength(1);
    // T02 : organisation C non validée
    const pc = (
      await one(
        act(w.u.sellerC, "select product_create($1,$2,'Produit C',null,null,null,null) id", [
          w.s.c1,
          category,
        ]),
      )
    ).id;
    await act(w.u.sellerC, "select sku_upsert($1,'C1','u',null,100,'b2c')", [pc]);
    expect(
      await denied(act(w.u.sellerC, "select product_set_status($1,'submitted',null)", [pc])),
    ).toBe(true);
  });
  it("un produit sans SKU ne peut pas être soumis ; un produit actif n'est plus modifiable", async () => {
    const p2 = (
      await one(
        act(w.u.sellerA, "select product_create($1,$2,'Sans SKU',null,null,null,null) id", [
          w.s.a1,
          category,
        ]),
      )
    ).id;
    expect(
      await errorOf(act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [p2])),
    ).toMatch(/SKU/);
    expect(
      await errorOf(
        act(w.u.sellerA, "select sku_upsert($1,'MIEL-500','pot',500,1,'both')", [product]),
      ),
    ).toMatch(/non modifiable/);
  });
  it("visibilité B2C / B2B : l'audience du SKU est respectée pour acheteur particulier et acheteur Business", async () => {
    const mk = async (code: string, aud: string) =>
      (
        await one(
          act(w.u.sellerA, "select sku_upsert($1,$2,'u',null,100,$3) id", [product, code, aud]),
        )
      ).id;
    // le produit actif n'est plus modifiable : nouveau produit pour tester l'audience
    const p = (
      await one(
        act(
          w.u.sellerA,
          "select product_create($1,$2,'Produit audiences',null,null,null,null) id",
          [w.s.a1, category],
        ),
      )
    ).id;
    const mkp = async (code: string, aud: string) =>
      act(w.u.sellerA, "select sku_upsert($1,$2,'u',null,100,$3)", [p, code, aud]);
    await mkp("B2C", "b2c");
    await mkp("B2B", "b2b");
    await mkp("BOTH", "both");
    await act(w.u.sellerA, "select product_set_status($1,'submitted',null)", [p]);
    await act(w.u.admin, "select product_set_status($1,'active','ok')", [p], adm);
    const codes = async (u: string) =>
      (
        await as(db, u, (q) =>
          q<{ code: string }>("select code from skus where product_id=$1 order by code", [p]),
        )
      ).map((r) => r.code);
    expect(await codes(w.u.buyer1)).toEqual(["B2C", "BOTH"]);
    expect(await codes(w.u.bizX)).toEqual(["B2B", "BOTH"]);
    expect(mk).toBeTypeOf("function");
  });
});

describe("stock : lots, journal, réservation atomique (T03)", () => {
  it("réception en stock par le vendeur, journal immuable, jamais négatif, pas pour un autre vendeur", async () => {
    await act(w.u.sellerA, "select stock_adjust($1,'LOT-1',1,'2027-06-01','réception')", [sku]);
    expect(
      await errorOf(act(w.u.sellerA, "select stock_adjust($1,'LOT-1',-5,null,'casse')", [sku])),
    ).toMatch(/insuffisant/);
    expect(
      await denied(act(w.u.sellerB, "select stock_adjust($1,'LOT-X',5,null,'x')", [sku])),
    ).toBe(true);
    expect(await denied(act(w.u.sellerA, "select stock_adjust($1,'LOT-1',1,null,'')", [sku]))).toBe(
      true,
    );
    expect(await denied(db.admin.query("update inventory_movements set delta = 99"))).toBe(true);
    expect(await as(db, w.u.sellerA, (q) => q("select id from inventory_movements"))).toHaveLength(
      1,
    );
    expect(await as(db, w.u.buyer1, (q) => q("select id from stock_lots"))).toHaveLength(0);
  });
  it("sans règle de configuration active, la réservation est refusée (défaut sûr)", async () => {
    expect(await errorOf(act(buyers[0]!, "select stock_reserve($1,1)", [sku]))).toMatch(
      /non configurée/,
    );
  });
  it("T03 : 16 acheteurs simultanés, un seul article en stock -> une seule réservation", async () => {
    // règle fictive de test (valeur non commerciale), créée puis activée par deux administrateurs distincts
    const v = (
      await one(
        act(
          w.u.admin,
          "select config_create_draft('stock.reservation','global',null,0,'2026-01-01',null,'{\"ttl_seconds\":600}','test') v",
          [],
          adm,
        ),
      )
    ).v;
    await act(
      w.u.admin,
      "select config_set_status('stock.reservation',$1,'validated','test')",
      [v],
      adm,
    );
    await act(
      w.u.admin2,
      "select config_set_status('stock.reservation',$1,'active','test')",
      [v],
      adm,
    );
    const tx = async (c: pg.Client, user: string) => {
      await c.query("begin");
      try {
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: user, role: "authenticated", aal: "aal1" }),
        ]);
        await c.query("select stock_reserve($1,1)", [sku]);
        await c.query("commit");
        return "ok";
      } catch (e) {
        await c.query("rollback");
        return (e as Error).message;
      }
    };
    const res = await Promise.all(pool.map((c, i) => tx(c, buyers[i]!)));
    expect(res.filter((r) => r === "ok")).toHaveLength(1);
    expect(res.filter((r) => /insuffisant/.test(r))).toHaveLength(15);
    expect(
      Number(
        (await db.admin.query("select count(*) n from stock_reservations where status='active'"))
          .rows[0].n,
      ),
    ).toBe(1);
  });
  it("expiration et libération rendent le stock ; consommation FEFO ; réservation d'autrui invisible", async () => {
    const r = (
      await db.admin.query("select id, buyer_id from stock_reservations where status='active'")
    ).rows[0];
    expect(await as(db, w.u.buyer2, (q) => q("select id from stock_reservations"))).toHaveLength(0);
    expect(await as(db, r.buyer_id, (q) => q("select id from stock_reservations"))).toHaveLength(1);
    await db.admin.query(
      "update stock_reservations set expires_at = now() - interval '1 second' where id=$1",
      [r.id],
    );
    // l'expiration libère immédiatement la disponibilité, même avant le passage du nettoyeur
    const again = await one(act(buyers[1]!, "select stock_reserve($1,1) id", [sku]));
    expect(again.id).toBeTruthy();
    expect(await errorOf(act(buyers[2]!, "select stock_reserve($1,1)", [sku]))).toMatch(
      /insuffisant/,
    );
    await act(buyers[1]!, "select stock_release($1)", [again.id]);
    expect(await denied(act(buyers[2]!, "select stock_release($1)", [again.id]))).toBe(true);
    // consommation (serveur) : décrémente le lot, journalise, une seule fois
    const r2 = (await one(act(buyers[2]!, "select stock_reserve($1,1) id", [sku]))).id;
    expect(await denied(act(buyers[2]!, "select stock_consume($1)", [r2]))).toBe(true); // réservé au serveur
    await db.admin.query("set role service_role");
    await db.admin.query("select stock_consume($1)", [r2]);
    await db.admin.query("reset role");
    expect(
      Number(
        (await db.admin.query("select quantity_on_hand q from stock_lots where lot_code='LOT-1'"))
          .rows[0].q,
      ),
    ).toBe(0);
    await db.admin.query("set role service_role");
    await expect(db.admin.query("select stock_consume($1)", [r2])).rejects.toThrow();
    await db.admin.query("reset role");
    expect(
      Number(
        (
          await db.admin.query(
            "select count(*) n from inventory_movements where kind='consumption'",
          )
        ).rows[0].n,
      ),
    ).toBe(1);
  });
  it("un article non public (brouillon) ne se réserve pas", async () => {
    const p = (
      await one(
        act(w.u.sellerA, "select product_create($1,$2,'Brouillon',null,null,null,null) id", [
          w.s.a1,
          category,
        ]),
      )
    ).id;
    const k = (
      await one(act(w.u.sellerA, "select sku_upsert($1,'D1','u',null,100,'both') id", [p]))
    ).id;
    await act(w.u.sellerA, "select stock_adjust($1,'L',10,null,'réception')", [k]);
    expect(await errorOf(act(buyers[3]!, "select stock_reserve($1,1)", [k]))).toMatch(
      /indisponible/,
    );
  });
});
