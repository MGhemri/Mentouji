import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { createUser, PASSWORD } from "./stack-helpers";

/**
 * Commandes côté vendeur sur la VRAIE pile : progression (préparation, expédition) puis refus à la livraison d'une commande à
 * payer à la livraison : stock remis, commande « refusée ». Préparation en SQL. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const tag = randomUUID().slice(0, 6);
const sellerEmail = `so-vendeur-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
let sku = "";
let orderId = "";

const login = async (page: Page, email: string) => {
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
};
const stock = async () =>
  (await db.query("select sum(quantity_on_hand)::int n from stock_lots where sku_id=$1", [sku]))
    .rows[0].n as number;

test.beforeAll(async () => {
  const seller = await createUser(sellerEmail);
  const buyer = await createUser(`so-acheteur-${Date.now()}@example.test`);
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  const org = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER',$1,'validated') returning id",
      [`Vendeur commandes ${tag}`],
    )
  ).rows[0].id;
  await db.query(
    "insert into memberships (user_id, organization_id, status, is_owner) values ($1,$2,'active',true)",
    [seller, org],
  );
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'SELLER','organization',$2)",
    [seller, org],
  );
  const store = (
    await db.query(
      "insert into stores (organization_id, name, status) values ($1,'Boutique commandes','active') returning id",
      [org],
    )
  ).rows[0].id;
  const cat = (
    await db.query(
      "insert into categories (slug, name_fr, name_ar, active) values ($1,'Commandes','طلبات',true) returning id",
      [`so-${tag}`],
    )
  ).rows[0].id;
  const product = (
    await db.query(
      "insert into products (store_id, category_id, name_fr, status) values ($1,$2,$3,'active') returning id",
      [store, cat, `Produit commandes ${tag}`],
    )
  ).rows[0].id;
  sku = (
    await db.query(
      "insert into skus (product_id, code, unit, price_cents, audience) values ($1,$2,'pot',2000,'both') returning id",
      [product, `SO-${tag}`],
    )
  ).rows[0].id;
  await db.query("insert into stock_lots (sku_id, lot_code, quantity_on_hand) values ($1,'L1',5)", [
    sku,
  ]);
  orderId = (
    await db.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address, payment_method) values ($1,$2,'paid_simulated',4000,'{}','cod') returning id",
      [buyer, store],
    )
  ).rows[0].id;
  await db.query(
    "insert into order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity) values ($1,$2,'SO','Produit',2000,2)",
    [orderId, sku],
  );
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("vendeur : préparation, expédition, refus à la livraison avec stock remis", async ({
  page,
}) => {
  await login(page, sellerEmail);
  await page.goto(`${BASE}/fr/vendeur/commandes`);
  const row = page.getByTestId("seller-orders").locator("li").filter({ hasText: "Payée" });
  await row.getByRole("button", { name: "Passer en préparation" }).click();
  await expect(page.getByTestId("seller-orders")).toContainText("En préparation");
  await page.getByRole("button", { name: "Marquer expédiée" }).click();
  await expect(page.getByTestId("seller-orders")).toContainText("Expédiée");
  await page.fill('input[name="reason"]', "client absent");
  await page.getByRole("button", { name: "Refusée à la livraison" }).click();
  await expect
    .poll(
      async () =>
        (await db.query("select status from orders where id=$1", [orderId])).rows[0].status,
    )
    .toBe("refused");
  expect(await stock()).toBe(7);
  await expect(page.getByTestId("seller-orders")).toContainText("Refusée à la livraison");
});
