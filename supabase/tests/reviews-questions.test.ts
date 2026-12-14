import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Avis vérifiés, questions-réponses et masquage : lecture publique sans identité. Données fictives. */
let db: Db;
let w: World;
let product: string;
let sku: string;
let delivered: string;
let review: string;
const o = { commit: true, aal: "aal2" } as const;
const act = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  as(db, user, (q) => q<T>(sql, params), o);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const cat = (await act(w.u.admin, "select category_upsert('cat',null,'C','ف',true,'t') id"))[0]!
    .id as string;
  product = (
    await act(w.u.sellerA, "select product_create($1,$2,'Miel',null,null,null,null) id", [
      w.s.a1,
      cat,
    ])
  )[0]!.id as string;
  sku = (
    await act(w.u.sellerA, "select sku_upsert($1,'M1','pot',500,'100000','b2c') id", [product])
  )[0]!.id as string;
  await db.admin.query("update products set status='active' where id=$1", [product]);
  const mk = async (status: string) => {
    const id = (
      await db.admin.query(
        "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,$3::order_status,100000,'{}') returning id",
        [w.u.buyer1, w.s.a1, status],
      )
    ).rows[0].id as string;
    await db.admin.query("insert into order_items values ($1,$2,'M1','Miel',100000,1)", [id, sku]);
    return id;
  };
  delivered = await mk("delivered");
  (globalThis as { pending?: string }).pending = await mk("shipped");
});
afterAll(async () => db.drop());

describe("avis vérifiés", () => {
  it("seul l'acheteur d'une commande livrée peut donner un avis, une fois", async () => {
    const pending = (globalThis as { pending?: string }).pending!;
    const rate = (u: string, ord: string, r = 5) =>
      act(u, "select product_review_submit($1,$2,$3,'Très bon miel') id", [product, ord, r]);
    expect(await errorOf(rate(w.u.buyer1, pending))).toMatch(/réservé/);
    expect(await errorOf(rate(w.u.buyer2, delivered))).toMatch(/réservé/);
    expect(await errorOf(rate(w.u.buyer1, delivered, 6))).not.toBe("");
    review = (await rate(w.u.buyer1, delivered))[0]!.id as string;
    expect(await errorOf(rate(w.u.buyer1, delivered))).not.toBe("");
  });
  it("lecture publique sans identité ; masqué par le back-office avec motif", async () => {
    const pub = await as(db, null, (q) =>
      q("select id, rating from product_reviews where product_id=$1", [product]),
    );
    expect(pub).toHaveLength(1);
    expect(await errorOf(as(db, null, (q) => q("select buyer_id from product_reviews")))).not.toBe(
      "",
    );
    expect(
      await errorOf(act(w.u.sellerA, "select feedback_hide('review',$1,true,'x')", [review])),
    ).toMatch(/catalog\.moderate/);
    expect(
      await errorOf(act(w.u.admin, "select feedback_hide('review',$1,true,null)", [review])),
    ).toMatch(/Motif/);
    await act(w.u.admin, "select feedback_hide('review',$1,true,'propos injurieux')", [review]);
    expect(await as(db, null, (q) => q("select id from product_reviews"))).toHaveLength(0);
  });
});

describe("produits évaluables d'une commande", () => {
  it("liste les produits d'une commande livrée de l'acheteur, même archivés ; refuse sinon", async () => {
    await db.admin.query("update products set status='archived' where id=$1", [product]);
    const rows = await act<{ product_id: string; name: string }>(
      w.u.buyer1,
      "select * from order_review_products($1)",
      [delivered],
    );
    expect(rows).toEqual([{ product_id: product, name: "Miel" }]);
    const pending = (globalThis as { pending?: string }).pending!;
    expect(await errorOf(act(w.u.buyer1, "select * from order_review_products($1)", [pending]))).toMatch(/introuvable/);
    expect(await errorOf(act(w.u.buyer2, "select * from order_review_products($1)", [delivered]))).toMatch(/introuvable/);
    expect(await errorOf(as(db, null, (q) => q("select * from order_review_products($1)", [delivered])))).not.toBe("");
    await db.admin.query("update products set status='active' where id=$1", [product]);
  });
});

describe("questions-réponses", () => {
  it("tout compte pose une question, la boutique répond, pas une autre boutique", async () => {
    const q = (
      await act(w.u.buyer2, "select product_question_ask($1,'Est-il bio ?') id", [product])
    )[0]!.id as string;
    expect(
      await errorOf(act(w.u.sellerB, "select product_question_answer($1,'Oui')", [q])),
    ).toMatch(/store\.manage/);
    await act(w.u.sellerA, "select product_question_answer($1,'Oui, certifié')", [q]);
    const pub = await as(db, null, (x) =>
      x<{ answer: string }>("select answer from product_questions where id=$1", [q]),
    );
    expect(pub[0]!.answer).toBe("Oui, certifié");
    expect(
      await errorOf(as(db, null, (x) => x("select asker_id from product_questions"))),
    ).not.toBe("");
    expect(
      await errorOf(
        as(db, null, (x) => x("select product_question_ask($1,'Bonjour ?')", [product])),
      ),
    ).not.toBe("");
  });
});
