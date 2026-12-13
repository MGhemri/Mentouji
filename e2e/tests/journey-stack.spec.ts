import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";

/**
 * Parcours acheteur de bout en bout sur la VRAIE pile : catalogue -> fiche -> panier -> adresse -> validation (paiement SIMULÉ)
 * -> commande visible -> stock décrémenté. Les données de départ (vendeur validé, boutique active, produit actif, stock,
 * règle de réservation) sont posées en SQL par un compte administrateur de base : le test vérifie l'application, pas la
 * préparation. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const API = process.env.API_URL ?? "";
const SERVICE = process.env.SERVICE_ROLE_KEY ?? "";
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const PASSWORD = "Mdp-de-test-" + Date.now();
const NAME = `Miel de test ${randomUUID().slice(0, 6)}`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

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

let db: pg.Client;
let sku = "";

test.beforeAll(async () => {
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  const seller = await createUser(`vendeur-${Date.now()}@example.test`);
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  const org = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER','Vendeur de test','validated') returning id",
    )
  ).rows[0].id;
  const store = (
    await db.query(
      "insert into stores (organization_id, name, status) values ($1,'Boutique de test','active') returning id",
      [org],
    )
  ).rows[0].id;
  const cat = (
    await db.query(
      "insert into categories (slug, name_fr, name_ar, active) values ($1,'Miels','عسل',true) returning id",
      [`miels-${randomUUID().slice(0, 6)}`],
    )
  ).rows[0].id;
  const product = (
    await db.query(
      "insert into products (store_id, category_id, name_fr, status) values ($1,$2,$3,'active') returning id",
      [store, cat, NAME],
    )
  ).rows[0].id;
  sku = (
    await db.query(
      "insert into skus (product_id, code, unit, price_cents, audience) values ($1,'MIEL-E2E','pot',123450,'both') returning id",
      [product],
    )
  ).rows[0].id;
  await db.query("insert into stock_lots (sku_id, lot_code, quantity_on_hand) values ($1,'L1',5)", [
    sku,
  ]);
  await db.query(
    "insert into config_rule_versions (rule_key, version, scope, valid_from, status, params, author_id, approved_by, reason) values ('stock.reservation', (select coalesce(max(version),0)+1 from config_rule_versions where rule_key='stock.reservation'), 'global', now() - interval '1 day', 'active', '{\"ttl_seconds\":600}', $1, $1, 'préparation e2e')",
    [seller],
  );
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("acheteur : catalogue -> panier -> adresse -> commande simulée -> suivi, stock décrémenté", async ({
  page,
}) => {
  const email = `acheteur-${Date.now()}@example.test`;
  await createUser(email);
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);

  await page.goto(`${BASE}/fr/catalogue?q=${encodeURIComponent(NAME)}`);
  await page.getByRole("link", { name: NAME }).click();
  await expect(page.getByText(/1\s234,50/)).toBeVisible();
  await page.getByRole("button", { name: "Ajouter au panier" }).click();
  await expect(page).toHaveURL(/\/fr\/panier/);
  await expect(page.getByTestId("cart-items")).toContainText(NAME);

  await page.fill('input[name="label"]', "Maison");
  await page.fill('input[name="recipient"]', "Acheteur Fictif");
  await page.fill('input[name="line1"]', "1 rue Fictive");
  await page.selectOption('select[name="wilaya"]', "16");
  // La commune dépend de la wilaya : la liste se charge à la demande (référentiel de 1 541 communes).
  await expect(page.locator('select[name="commune"] option').nth(1)).toBeAttached({
    timeout: 15000,
  });
  await page.selectOption('select[name="commune"]', { index: 1 });
  await page.getByRole("button", { name: "Enregistrer l'adresse" }).click();
  await expect(page.getByText("Paiement simulé")).toBeVisible();
  await page.getByRole("button", { name: /Valider la commande/ }).click();

  await expect(page).toHaveURL(/\/fr\/commandes/);
  await expect(page.getByTestId("orders")).toContainText("Payée (simulation)");
  const left = (
    await db.query("select sum(quantity_on_hand)::int n from stock_lots where sku_id=$1", [sku])
  ).rows[0].n;
  expect(left).toBe(4);
  const o = (
    await db.query(
      "select o.total_cents::text t, o.payment_mode from orders o join order_items i on i.order_id = o.id where i.sku_id = $1 order by o.created_at desc limit 1",
      [sku],
    )
  ).rows[0];
  expect(o).toEqual({ t: "123450", payment_mode: "simulated" });

  // annulation avant préparation : statut annulé, stock remis (lot RETOUR), plus de bouton d'annulation
  await page.getByRole("button", { name: "Annuler la commande" }).click();
  await expect(page.getByTestId("orders")).toContainText("Annulée (remboursement simulé)");
  await expect(page.getByRole("button", { name: "Annuler la commande" })).toHaveCount(0);
  const back = (
    await db.query("select sum(quantity_on_hand)::int n from stock_lots where sku_id=$1", [sku])
  ).rows[0].n;
  expect(back).toBe(5);
});

test("un second acheteur ne voit pas les commandes du premier", async ({ page }) => {
  const email = `autre-${Date.now()}@example.test`;
  await createUser(email);
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
  await page.goto(`${BASE}/fr/commandes`);
  await expect(page.getByText("Aucune commande.")).toBeVisible();
});

test("API /v1 : l'export des données personnelles ne contient que le compte connecté", async ({
  page,
}) => {
  const email = `export-${Date.now()}@example.test`;
  await createUser(email);
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
  const r = await page.request.get(`${BASE}/api/v1/me/export`);
  expect(r.status()).toBe(200);
  const body = (await r.json()) as { data: { orders: unknown[]; addresses: unknown[] } };
  expect(body.data.orders).toHaveLength(0);
  expect(body.data.addresses).toHaveLength(0);
});
