import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

/**
 * Appel d'offres avec comparatif sur la VRAIE pile : l'acheteur Business publie un appel d'offres, deux vendeurs répondent
 * (prix et délais différents), l'acheteur voit le comparatif (moins cher / plus rapide), retient une offre ; un vendeur ne
 * voit jamais l'offre du concurrent. Préparation (organisations, rôles, drapeau business.rfq) posée en SQL. Données
 * fictives, aucun montant commercial réel. Exécuté seulement avec E2E_STACK=1.
 */
const API = process.env.API_URL ?? "";
const SERVICE = process.env.SERVICE_ROLE_KEY ?? "";
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const PASSWORD = "Mdp-de-test-" + Date.now();
const tag = randomUUID().slice(0, 6);
const TITLE = `Huile d'olive en vrac ${tag}`;
const STORE_A = `Boutique Aurès ${tag}`;
const STORE_B = `Boutique Kabylie ${tag}`;
const buyerEmail = `rfq-acheteur-${Date.now()}@example.test`;
const sellerAEmail = `rfq-vendeur-a-${Date.now()}@example.test`;
const sellerBEmail = `rfq-vendeur-b-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;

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
const rfqCard = (page: Page) => page.getByTestId("rfqs").locator("> li", { hasText: TITLE });
const respond = async (page: Page, store: string, price: string, lead: string) => {
  await page.goto(`${BASE}/fr/appels-offres`);
  const card = rfqCard(page);
  await card.locator('select[name="store"]').selectOption({ label: store });
  await card.locator('input[name="price"]').fill(price);
  await card.locator('input[name="lead"]').fill(lead);
  // signal explicite de fin : la réponse de l'action serveur n'arrive qu'une fois l'offre enregistrée
  const saved = page.waitForResponse(
    (res) => res.request().method() === "POST" && res.url().includes("/appels-offres"),
  );
  await card.getByRole("button", { name: "Envoyer l'offre" }).click();
  expect((await saved).status()).toBeLessThan(400);
  await expect(page).toHaveURL(/\/fr\/appels-offres$/);
};

test.beforeAll(async () => {
  const buyer = await createUser(buyerEmail);
  const sellerA = await createUser(sellerAEmail);
  const sellerB = await createUser(sellerBEmail);
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  const org = async (type: string, name: string) =>
    (
      await db.query(
        "insert into organizations (type, name, status) values ($1,$2,'validated') returning id",
        [type, name],
      )
    ).rows[0].id as string;
  const borg = await org("BUSINESS", `Société fictive ${tag}`);
  const aorg = await org("SELLER", `Producteur A ${tag}`);
  const sorgB = await org("SELLER", `Producteur B ${tag}`);
  for (const [u, o, role] of [
    [buyer, borg, "BUSINESS_BUYER"],
    [sellerA, aorg, "SELLER"],
    [sellerB, sorgB, "SELLER"],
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
  for (const [o, name] of [
    [aorg, STORE_A],
    [sorgB, STORE_B],
  ] as const) {
    await db.query("insert into stores (organization_id, name, status) values ($1,$2,'active')", [
      o,
      name,
    ]);
  }
  await db.query("update feature_flags set enabled = true where flag = 'business.rfq'");
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("appel d'offres : publication -> deux offres -> comparatif -> offre retenue", async ({
  browser,
}) => {
  const buyerPage = await (await browser.newContext()).newPage();
  const aPage = await (await browser.newContext()).newPage();
  const bPage = await (await browser.newContext()).newPage();

  // 1. l'acheteur Business publie l'appel d'offres
  await login(buyerPage, buyerEmail);
  await buyerPage.goto(`${BASE}/fr/appels-offres`);
  const deadline = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await buyerPage.fill('input[name="title"]', TITLE);
  await buyerPage.fill('input[name="quantity"]', "10");
  await buyerPage.fill('input[name="unit"]', "litre");
  await buyerPage.fill('input[name="deadline"]', deadline);
  await buyerPage.getByRole("button", { name: "Publier", exact: true }).click();
  await expect(rfqCard(buyerPage)).toBeVisible();
  await expect(rfqCard(buyerPage).getByTestId("rfq-compare")).toHaveCount(0);

  // 2. deux vendeurs répondent : A moins cher mais plus lent, B plus cher mais plus rapide
  await login(aPage, sellerAEmail);
  await respond(aPage, STORE_A, "900,00", "7");
  // Une offre visible ne suffit pas à afficher le comparatif.
  await buyerPage.reload();
  await expect(rfqCard(buyerPage).locator("ul")).toContainText(STORE_A);
  await expect(rfqCard(buyerPage).getByTestId("rfq-compare")).toHaveCount(0);

  await login(bPage, sellerBEmail);
  await respond(bPage, STORE_B, "1000,00", "2");

  // 3. un vendeur ne voit pas l'offre de son concurrent, ni de comparatif
  await bPage.goto(`${BASE}/fr/appels-offres`);
  // (le nom de la boutique A figure dans la liste déroulante du formulaire : on vérifie la liste des offres)
  const offersB = rfqCard(bPage).locator("ul");
  await expect(offersB).toContainText(STORE_B);
  await expect(offersB).not.toContainText(STORE_A);
  await expect(rfqCard(bPage).getByTestId("rfq-compare")).toHaveCount(0);

  // 4. l'acheteur voit le comparatif : moins cher / plus rapide, totaux calculés
  await buyerPage.goto(`${BASE}/fr/appels-offres`);
  const rows = rfqCard(buyerPage).getByTestId("rfq-compare").locator("tbody tr");
  await expect(rows).toHaveCount(2);
  const rowA = rows.filter({ hasText: STORE_A });
  const rowB = rows.filter({ hasText: STORE_B });
  await expect(rowA).toContainText("moins cher");
  await expect(rowA).not.toContainText("plus rapide");
  await expect(rowB).toContainText("plus rapide");
  await expect(rowB).not.toContainText("moins cher");
  await expect(rowA).toContainText(/9\s?000,00/); // 10 x 900,00
  await expect(rowB).toContainText(/10\s?000,00/); // 10 x 1000,00

  // 5. il retient l'offre la plus rapide
  await rfqCard(buyerPage)
    .locator("li", { hasText: STORE_B })
    .getByRole("button", { name: "Retenir cette offre" })
    .click();
  await expect(rfqCard(buyerPage)).toContainText("retenue");
  const row = (
    await db.query(
      "select r.status, x.unit_price_cents::text p from rfqs r join rfq_responses x on x.id = r.awarded_response where r.title = $1",
      [TITLE],
    )
  ).rows[0];
  expect(row).toEqual({ status: "awarded", p: "100000" });
});
