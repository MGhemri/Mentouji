import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

/**
 * Devis professionnel multi-lignes sur la VRAIE pile : l'acheteur Business demande 2 lignes, le vendeur répond ligne par
 * ligne, l'acheteur accepte -> commande SIMULÉE au prix négocié, stock consommé. Préparation (organisations, rôles, offres B2B,
 * drapeau business.quotes) posée en SQL. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const API = process.env.API_URL ?? "";
const SERVICE = process.env.SERVICE_ROLE_KEY ?? "";
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const PASSWORD = "Mdp-de-test-" + Date.now();
const tag = randomUUID().slice(0, 6);
const NAME1 = `Dattes pro ${tag}`;
const NAME2 = `Sirop pro ${tag}`;
const buyerEmail = `pro-acheteur-${Date.now()}@example.test`;
const sellerEmail = `pro-vendeur-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
let sku1 = "";
let sku2 = "";

const createUser = async (email: string): Promise<string> => {
  const r = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  expect(r.status).toBe(200);
  return ((await r.json()) as { id: string }).id;
};
const login = async (page: Page, email: string) => {
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
};
const stockOf = async (sku: string) =>
  (await db.query("select sum(quantity_on_hand)::int n from stock_lots where sku_id=$1", [sku]))
    .rows[0].n as number;

test.beforeAll(async () => {
  const buyer = await createUser(buyerEmail);
  const seller = await createUser(sellerEmail);
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  const sorg = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER','Vendeur pro UI','validated') returning id",
    )
  ).rows[0].id;
  const borg = (
    await db.query(
      "insert into organizations (type, name, status) values ('BUSINESS','Société fictive UI','validated') returning id",
    )
  ).rows[0].id;
  for (const [u, o, role] of [
    [seller, sorg, "SELLER"],
    [buyer, borg, "BUSINESS_BUYER"],
  ] as const) {
    await db.query(
      "insert into memberships (user_id, organization_id, status, is_owner) values ($1,$2,'active',true)",
      [u, o],
    );
    await db.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,$2,'organization',$3)",
      [u, role, o],
    );
  }
  const store = (
    await db.query(
      "insert into stores (organization_id, name, status) values ($1,'Boutique pro UI','active') returning id",
      [sorg],
    )
  ).rows[0].id;
  const cat = (
    await db.query(
      "insert into categories (slug, name_fr, name_ar, active) values ($1,'Produits pro','منتجات',true) returning id",
      [`pro-${tag}`],
    )
  ).rows[0].id;
  const mk = async (name: string, code: string) => {
    const p = (
      await db.query(
        "insert into products (store_id, category_id, name_fr, status) values ($1,$2,$3,'active') returning id",
        [store, cat, name],
      )
    ).rows[0].id;
    const s = (
      await db.query(
        "insert into skus (product_id, code, unit, price_cents, audience) values ($1,$2,'carton',100000,'b2b') returning id",
        [p, code],
      )
    ).rows[0].id as string;
    await db.query(
      "insert into stock_lots (sku_id, lot_code, quantity_on_hand) values ($1,'L1',100)",
      [s],
    );
    return s;
  };
  sku1 = await mk(NAME1, `DATT-${tag}`);
  sku2 = await mk(NAME2, `SIRO-${tag}`);
  await db.query(
    "insert into buyer_addresses (user_id, label, recipient, line1, city, wilaya) values ($1,'Dépôt','Société Fictive','1 zone fictive','Alger','Alger')",
    [buyer],
  );
  await db.query("update feature_flags set enabled = true where flag = 'business.quotes'");
  await db.query(
    "insert into config_rule_versions (rule_key, version, scope, valid_from, status, params, author_id, approved_by, reason) select 'stock.reservation', (select coalesce(max(version),0)+1 from config_rule_versions where rule_key='stock.reservation'), 'global', now() - interval '1 day', 'active', '{\"ttl_seconds\":600}', $1, $1, 'préparation e2e' where not exists (select 1 from config_rule_versions where rule_key='stock.reservation' and status='active')",
    [seller],
  );
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("devis à deux lignes : demande -> offre ligne par ligne -> acceptation -> commande simulée", async ({
  browser,
}) => {
  const buyerPage = await (await browser.newContext()).newPage();
  const sellerPage = await (await browser.newContext()).newPage();

  // 1. l'acheteur Business demande deux lignes (même boutique)
  await login(buyerPage, buyerEmail);
  await buyerPage.goto(`${BASE}/fr/devis`);
  await buyerPage.selectOption('select[name="sku1"]', sku1);
  await buyerPage.fill('input[name="qty1"]', "10");
  await buyerPage.selectOption('select[name="sku2"]', sku2);
  await buyerPage.fill('input[name="qty2"]', "5");
  await buyerPage.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(buyerPage.getByTestId("quotes")).toContainText("Demandé");

  // 2. le vendeur voit 2 lignes et répond avec un prix par ligne
  await login(sellerPage, sellerEmail);
  await sellerPage.goto(`${BASE}/fr/vendeur/devis`);
  await expect(sellerPage.getByTestId("seller-quotes")).toContainText("2 ligne(s)");
  await sellerPage.locator('input[name="price"]').nth(0).fill("900,00");
  await sellerPage.locator('input[name="price"]').nth(1).fill("700,00");
  await sellerPage.getByRole("button", { name: "Envoyer l'offre" }).click();
  await expect(sellerPage.getByTestId("seller-quotes")).toContainText("Offre reçue");
  expect(sellerPage.url()).not.toContain("erreur");

  // 3. l'acheteur voit l'offre (total calculé par la base) et accepte
  await buyerPage.goto(`${BASE}/fr/devis`);
  await expect(buyerPage.getByTestId("quotes")).toContainText("Offre reçue");
  const total = (
    await db.query(
      "select total_cents::text t from quote_versions order by created_at desc limit 1",
    )
  ).rows[0].t;
  expect(total).toBe(String(10 * 90000 + 5 * 70000));
  await buyerPage.getByRole("button", { name: /Accepter/ }).click();
  await expect(buyerPage).toHaveURL(/\/fr\/commandes/);
  await expect(buyerPage.getByTestId("orders")).toContainText("Payée (simulation)");

  // 4. commande au prix négocié, deux lignes, stock consommé
  const items = (
    await db.query(
      "select sku_id, quantity, unit_price_cents::text p from order_items where sku_id = any($1) order by quantity",
      [[sku1, sku2]],
    )
  ).rows;
  expect(items).toEqual([
    { sku_id: sku2, quantity: 5, p: "70000" },
    { sku_id: sku1, quantity: 10, p: "90000" },
  ]);
  expect(await stockOf(sku1)).toBe(90);
  expect(await stockOf(sku2)).toBe(95);
});
