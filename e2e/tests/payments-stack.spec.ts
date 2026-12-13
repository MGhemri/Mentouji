import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { createUser, loginAndEnroll, PASSWORD } from "./stack-helpers";

/**
 * Paiement par preuve sur la VRAIE pile : l'acheteur choisit BaridiMob au panier, la commande attend la preuve, il dépose un
 * justificatif (bucket privé), l'administration le valide au back-office (aal2) et la commande est confirmée. Aucun encaissement
 * réel. Préparation en SQL. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const BO = "http://localhost:3001";
const tag = randomUUID().slice(0, 6);
const buyerEmail = `pay-acheteur-${Date.now()}@example.test`;
const adminEmail = `pay-admin-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
let sku = "";
let buyerId = "";

const login = async (page: Page, email: string) => {
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
};

test.beforeAll(async () => {
  buyerId = await createUser(buyerEmail);
  const admin = await createUser(adminEmail);
  const seller = await createUser(`pay-vendeur-${Date.now()}@example.test`);
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'ADMIN','global',null)",
    [admin],
  );
  const org = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER',$1,'validated') returning id",
      [`Vendeur paiement ${tag}`],
    )
  ).rows[0].id;
  const store = (
    await db.query(
      "insert into stores (organization_id, name, status) values ($1,'Boutique paiement','active') returning id",
      [org],
    )
  ).rows[0].id;
  const cat = (
    await db.query(
      "insert into categories (slug, name_fr, name_ar, active) values ($1,'Paiement','دفع',true) returning id",
      [`pay-${tag}`],
    )
  ).rows[0].id;
  const product = (
    await db.query(
      "insert into products (store_id, category_id, name_fr, status) values ($1,$2,$3,'active') returning id",
      [store, cat, `Produit paiement ${tag}`],
    )
  ).rows[0].id;
  sku = (
    await db.query(
      "insert into skus (product_id, code, unit, price_cents, audience) values ($1,$2,'pot',2000,'both') returning id",
      [product, `PAY-${tag}`],
    )
  ).rows[0].id;
  await db.query("insert into stock_lots (sku_id, lot_code, quantity_on_hand) values ($1,'L1',5)", [
    sku,
  ]);
  await db.query(
    "insert into store_payment_methods (store_id, method, enabled, updated_by) values ($1,'baridimob',true,$2)",
    [store, seller],
  );
  for (const [key, params] of [
    ["orders.payment", '{"proof_hours":48,"proof_hours_perishable":24,"max_cod_refusals":3}'],
    ["stock.reservation", '{"ttl_seconds":600}'],
  ] as const)
    await db.query(
      "insert into config_rule_versions (rule_key, version, scope, valid_from, status, params, author_id, approved_by, reason) values ($1, (select coalesce(max(version),0)+1 from config_rule_versions where rule_key=$1), 'global', now() - interval '1 day', 'active', $2, $3, $3, 'préparation e2e')",
      [key, params, seller],
    );
  await db.query(
    "insert into buyer_addresses (user_id, label, recipient, line1, city, wilaya) values ($1,'Maison','Test','1 rue Fictive','Alger','Alger')",
    [buyerId],
  );
  await db.query("insert into cart_items (buyer_id, sku_id, quantity) values ($1,$2,2)", [
    buyerId,
    sku,
  ]);
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("BaridiMob : commande en attente, preuve déposée, validée au back-office, commande confirmée", async ({
  browser,
}) => {
  const buyerPage = await (await browser.newContext()).newPage();
  await login(buyerPage, buyerEmail);
  await buyerPage.goto(`${BASE}/fr/panier`);
  await buyerPage.selectOption('select[name="method"]', "baridimob");
  await buyerPage.getByRole("button", { name: /Valider la commande/ }).click();
  await buyerPage.waitForURL(`${BASE}/fr/commandes`);
  await expect(buyerPage.getByTestId("orders")).toContainText(
    "En attente de la preuve de paiement",
  );

  await buyerPage.setInputFiles('input[name="file"]', {
    name: "preuve.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 preuve fictive"),
  });
  await buyerPage.getByRole("button", { name: "Envoyer la preuve" }).click();
  await expect
    .poll(
      async () =>
        (
          await db.query(
            "select count(*)::int n from payment_proofs where status='pending' and order_id in (select id from orders where buyer_id=$1)",
            [buyerId],
          )
        ).rows[0].n,
    )
    .toBe(1);

  const adminPage = await (await browser.newContext()).newPage();
  await loginAndEnroll(adminPage, BO, adminEmail);
  await adminPage.goto(`${BO}/fr/preuves`);
  await expect(adminPage.getByTestId("proofs")).toContainText("Ouvrir la preuve");
  await adminPage.getByRole("button", { name: "Valider" }).first().click();
  await expect
    .poll(
      async () =>
        (await db.query("select status from orders where buyer_id=$1", [buyerId])).rows[0].status,
    )
    .toBe("paid_simulated");
  await buyerPage.goto(`${BASE}/fr/commandes`);
  await expect(buyerPage.getByTestId("orders")).toContainText("Payée (simulation)");

  // La règle de paiement active est visible et administrable au back-office.
  await adminPage.goto(`${BO}/fr/regles-retours`);
  await expect(adminPage.getByTestId("payment-rules")).toContainText("proof_hours");
});
