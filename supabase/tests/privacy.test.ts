import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Export, effacement (pseudonymisation) et rétention des données personnelles. Données fictives. */
let db: Db;
let w: World;
let victim: string;
const act = (u: string, sql: string, params: unknown[] = []) =>
  as(db, u, (q) => q<Record<string, unknown>>(sql, params), { commit: true });

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  victim = await mkUser(db, "victime");
  await act(
    victim,
    "select address_upsert('Maison','Personne Fictive','1 rue Fictive','Alger','Alger')",
  );
  const a = (await db.admin.query("select id from buyer_addresses where user_id=$1", [victim]))
    .rows[0].id;
  // commande préexistante insérée directement (le parcours complet est testé dans orders.test.ts)
  await db.admin.query(
    "insert into orders (buyer_id, store_id, total_cents, address) values ($1,$2,1000,(select to_jsonb(b) from buyer_addresses b where id=$3))",
    [victim, w.s.a1, a],
  );
});
afterAll(async () => db.drop());

describe("données personnelles", () => {
  it("l'export ne contient que les données de l'utilisateur et il est audité ; l'anonyme est refusé", async () => {
    const r = (await act(victim, "select account_export() e"))[0]!.e as {
      addresses: { recipient: string }[];
      orders: unknown[];
    };
    expect(r.addresses).toHaveLength(1);
    expect(r.orders).toHaveLength(1);
    const other = (await act(w.u.buyer2, "select account_export() e"))[0]!.e as {
      addresses: unknown[];
      orders: unknown[];
    };
    expect(other.addresses).toHaveLength(0);
    expect(other.orders).toHaveLength(0);
    expect(
      (await db.admin.query("select count(*) n from audit_events where action='privacy.exported'"))
        .rows[0].n,
    ).toBe("2");
    expect(await denied(as(db, null, (q) => q("select account_export()")))).toBe(true);
  });
  it("l'effacement est refusé à un propriétaire d'organisation ou à un titulaire de rôle", async () => {
    expect(await errorOf(act(w.u.sellerA, "select account_erase()"))).toMatch(/Transférez/);
  });
  it("l'effacement supprime adresses et panier, anonymise les commandes (conservées) et désactive le profil", async () => {
    await act(victim, "select account_erase()");
    expect(
      (await db.admin.query("select count(*) n from buyer_addresses where user_id=$1", [victim]))
        .rows[0].n,
    ).toBe("0");
    const o = (await db.admin.query("select address from orders where buyer_id=$1", [victim]))
      .rows[0];
    expect(o.address).toEqual({ erased: true });
    const p = (
      await db.admin.query("select display_name, disabled_at from profiles where id=$1", [victim])
    ).rows[0];
    expect(p.display_name).toBeNull();
    expect(p.disabled_at).not.toBeNull();
    // l'identité de connexion est neutralisée : plus d'adresse e-mail réelle, impossible de se reconnecter avec
    const u = (
      await db.admin.query("select email, raw_user_meta_data from auth.users where id=$1", [victim])
    ).rows[0];
    expect(u.email).toMatch(/@erased\.invalid$/);
    expect(u.email).not.toContain("victime");
    expect(u.raw_user_meta_data).toEqual({});
  });
  it("on ne peut effacer que son propre compte : l'effacement d'un utilisateur ne touche pas un autre", async () => {
    const other = (await db.admin.query("select email from auth.users where id=$1", [w.u.buyer2]))
      .rows[0];
    expect(other.email).not.toMatch(/erased\.invalid/);
    expect(await denied(as(db, null, (q) => q("select account_erase()")))).toBe(true);
  });
  it("la rétention supprime les paniers abandonnés au-delà de la durée configurée (service_role seulement)", async () => {
    const cat = (
      await db.admin.query(
        "insert into categories (slug,name_fr,name_ar,active) values ('c','C','ف',true) returning id",
      )
    ).rows[0].id;
    const prod = (
      await db.admin.query(
        "insert into products (store_id,category_id,name_fr,status) values ($1,$2,'P','active') returning id",
        [w.s.a1, cat],
      )
    ).rows[0].id;
    const sku = (
      await db.admin.query(
        "insert into skus (product_id,code,unit,price_cents,audience) values ($1,'S','u',100,'both') returning id",
        [prod],
      )
    ).rows[0].id;
    await db.admin.query(
      "insert into cart_items (buyer_id, sku_id, quantity, updated_at) values ($1,$3,1, now() - interval '31 days'), ($2,$3,1, now())",
      [w.u.buyer1, w.u.buyer2, sku],
    );
    expect(await denied(act(w.u.buyer1, "select privacy_purge_expired()"))).toBe(true);
    expect((await db.admin.query("select privacy_purge_expired() n")).rows[0].n).toBe(1);
    const left = (await db.admin.query("select buyer_id from cart_items")).rows;
    expect(left.map((r) => r.buyer_id)).toEqual([w.u.buyer2]);
  });
});
