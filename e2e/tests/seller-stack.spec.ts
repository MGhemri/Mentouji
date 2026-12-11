import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";

/**
 * Parcours vendeur sur la VRAIE pile : produit -> SKU (prix saisi en dinars) -> stock -> soumission à la modération.
 * Les droits sont ceux de la base (rôle SELLER sur une organisation validée) ; la préparation (organisation, boutique,
 * catégorie, rôle) est posée en SQL. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const API = process.env.API_URL ?? "";
const SERVICE = process.env.SERVICE_ROLE_KEY ?? "";
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const PASSWORD = "Mdp-de-test-" + Date.now();
const NAME = `Huile de test ${randomUUID().slice(0, 6)}`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
const email = `vendeur-ui-${Date.now()}@example.test`;

test.beforeAll(async () => {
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
  const user = ((await r.json()) as { id: string }).id;
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  const org = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER','Vendeur UI','validated') returning id",
    )
  ).rows[0].id;
  await db.query(
    "insert into memberships (user_id, organization_id, status, is_owner) values ($1,$2,'active',true)",
    [user, org],
  );
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'SELLER','organization',$2)",
    [user, org],
  );
  await db.query(
    "insert into stores (organization_id, name, status) values ($1,'Boutique UI','active')",
    [org],
  );
  await db.query(
    "insert into categories (slug, name_fr, name_ar, active) values ($1,'Huiles','زيوت',true)",
    [`huiles-${randomUUID().slice(0, 6)}`],
  );
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("vendeur : créer un produit, ajouter un SKU et du stock, soumettre à la modération", async ({
  page,
  request,
}) => {
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);

  await page.goto(`${BASE}/fr/vendeur/produits`);
  await expect(page.locator('select[name="store"] option')).toHaveText(["Boutique UI"]); // seules ses boutiques sont proposées
  await page.selectOption('select[name="category"]', { label: "Huiles" });
  await page.fill('input[name="name_fr"]', NAME);
  await page.getByRole("button", { name: "Créer le produit" }).click();
  await page.waitForLoadState("networkidle");
  // diagnostic lisible si la création échoue (message d'erreur affiché ou redirection)
  const seen = await page.locator("main").innerText();
  expect(`${page.url()} :: ${seen}`, "la création de produit doit réussir").not.toMatch(
    /erreur=|Création impossible/,
  );
  await page.getByRole("link", { name: NAME }).click();
  await expect(page.getByTestId("product-status")).toContainText("draft");

  await page.fill('input[name="code"]', "HUILE-1L");
  await page.fill('input[name="weight"]', "1000");
  await page.fill('input[name="price"]', "12,50");
  await page.getByRole("button", { name: "Enregistrer le SKU" }).click();
  await expect(page.getByTestId("seller-skus")).toContainText("HUILE-1L");

  await page.fill('input[name="lot"]', "L1");
  await page.fill('input[name="delta"]', "20");
  await page.fill('input[name="reason"]', "réception initiale");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByTestId("seller-skus")).toContainText("Stock : 20");

  const price = (await db.query("select price_cents::text p from skus where code='HUILE-1L'"))
    .rows[0].p;
  expect(price).toBe("1250");

  await page.getByRole("button", { name: "Soumettre à la modération" }).click();
  await expect(page.getByTestId("product-status")).toContainText("submitted");
  // un produit soumis n'est pas public : un visiteur anonyme (sans cookies) ne le voit pas dans le catalogue
  const anon = await request.get(`${BASE}/fr/catalogue?q=${encodeURIComponent(NAME)}`);
  // le terme cherché est renvoyé dans le champ de recherche (attribut) : on vérifie l'absence du lien produit
  expect(await anon.text()).not.toContain(`>${NAME}<`);
});

test("un retrait de stock supérieur au disponible est refusé avec un message d'erreur", async ({
  page,
}) => {
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
  await page.goto(`${BASE}/fr/vendeur/produits`);
  await page.getByRole("link", { name: NAME }).click();
  await page.fill('input[name="lot"]', "L1");
  await page.fill('input[name="delta"]', "-999");
  await page.fill('input[name="reason"]', "test");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  const n = (
    await db.query(
      "select sum(l.quantity_on_hand)::int n from stock_lots l join skus k on k.id=l.sku_id where k.code='HUILE-1L'",
    )
  ).rows[0].n;
  expect(n).toBe(20);
});
