import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { createUser, PASSWORD } from "./stack-helpers";

/**
 * Retour après livraison sur la VRAIE pile : l'acheteur demande un retour sur une commande livrée (fenêtre lue dans la
 * configuration versionnée), le vendeur accepte puis confirme la réception : stock remis, commande « retournée »,
 * remboursement simulé. Préparation en SQL. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const tag = randomUUID().slice(0, 6);
const buyerEmail = `ret-acheteur-${Date.now()}@example.test`;
const sellerEmail = `ret-vendeur-${Date.now()}@example.test`;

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
  const buyer = await createUser(buyerEmail);
  const seller = await createUser(sellerEmail);
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  const org = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER',$1,'validated') returning id",
      [`Vendeur retours ${tag}`],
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
      "insert into stores (organization_id, name, status) values ($1,'Boutique retours','active') returning id",
      [org],
    )
  ).rows[0].id;
  const cat = (
    await db.query(
      "insert into categories (slug, name_fr, name_ar, active) values ($1,'Retours','إرجاع',true) returning id",
      [`ret-${tag}`],
    )
  ).rows[0].id;
  const product = (
    await db.query(
      "insert into products (store_id, category_id, name_fr, status) values ($1,$2,$3,'active') returning id",
      [store, cat, `Produit retour ${tag}`],
    )
  ).rows[0].id;
  sku = (
    await db.query(
      "insert into skus (product_id, code, unit, price_cents, audience) values ($1,$2,'pot',2000,'both') returning id",
      [product, `RET-${tag}`],
    )
  ).rows[0].id;
  await db.query("insert into stock_lots (sku_id, lot_code, quantity_on_hand) values ($1,'L1',5)", [
    sku,
  ]);
  orderId = (
    await db.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,'delivered',4000,'{}') returning id",
      [buyer, store],
    )
  ).rows[0].id;
  await db.query(
    "insert into order_items (order_id, sku_id, sku_code, product_name, unit_price_cents, quantity) values ($1,$2,'RET','Produit',2000,2)",
    [orderId, sku],
  );
  await db.query(
    "insert into order_events (order_id, status, reason) values ($1,'delivered','livraison de test')",
    [orderId],
  );
  await db.query(
    "insert into config_rule_versions (rule_key, version, scope, valid_from, status, params, author_id, approved_by, reason) values ('orders.returns', (select coalesce(max(version),0)+1 from config_rule_versions where rule_key='orders.returns'), 'global', now() - interval '1 day', 'active', '{\"window_days\":7}', $1, $1, 'préparation e2e')",
    [seller],
  );
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("retour : demande de l'acheteur, acceptation et réception par le vendeur, stock remis", async ({
  browser,
}) => {
  const buyerPage = await (await browser.newContext()).newPage();
  const sellerPage = await (await browser.newContext()).newPage();

  await login(buyerPage, buyerEmail);
  await buyerPage.goto(`${BASE}/fr/commandes`);
  await buyerPage.fill('input[name="reason"]', "produit abîmé");
  await buyerPage.getByRole("button", { name: "Demander un retour" }).click();
  await expect(buyerPage.getByTestId("orders")).toContainText("Retour demandé");

  await login(sellerPage, sellerEmail);
  await sellerPage.goto(`${BASE}/fr/vendeur/retours`);
  await expect(sellerPage.getByTestId("seller-returns")).toContainText("produit abîmé");
  await sellerPage.getByRole("button", { name: "Accepter" }).click();
  await expect(sellerPage.getByTestId("seller-returns")).toContainText("Retour accepté");
  expect(await stock()).toBe(5);
  await sellerPage.getByRole("button", { name: /Marchandise reçue/ }).click();
  await expect
    .poll(
      async () =>
        (await db.query("select status from orders where id=$1", [orderId])).rows[0].status,
    )
    .toBe("returned");
  expect(await stock()).toBe(7);

  await buyerPage.goto(`${BASE}/fr/commandes`);
  await expect(buyerPage.getByTestId("orders")).toContainText("Retournée (remboursement simulé)");
});
