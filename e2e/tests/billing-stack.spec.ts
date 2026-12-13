import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { createUser, loginAndEnroll, PASSWORD } from "./stack-helpers";

/**
 * Facturation mensuelle vendeur sur la VRAIE pile : l'administration (aal2) enregistre un contrat, émet les factures du mois
 * (commission sur le livré), le vendeur voit sa facture, l'administration la marque payée. Préparation en SQL. Données fictives.
 */
const DB_URL = process.env.DB_URL ?? "";
const BASE = "http://localhost:3000";
const BO = "http://localhost:3001";
const tag = randomUUID().slice(0, 6);
const ORG = `Vendeur facture ${tag}`;
const adminEmail = `bill-admin-${Date.now()}@example.test`;
const sellerEmail = `bill-vendeur-${Date.now()}@example.test`;
const month = new Date().toISOString().slice(0, 7);

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
let orgId = "";

const loginWeb = async (page: Page, email: string) => {
  await page.goto(`${BASE}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BASE}/fr`);
};

test.beforeAll(async () => {
  const admin = await createUser(adminEmail);
  const seller = await createUser(sellerEmail);
  const buyer = await createUser(`bill-acheteur-${Date.now()}@example.test`);
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'ADMIN','global',null)",
    [admin],
  );
  orgId = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER',$1,'validated') returning id",
      [ORG],
    )
  ).rows[0].id;
  await db.query(
    "insert into memberships (user_id, organization_id, status, is_owner) values ($1,$2,'active',true)",
    [seller, orgId],
  );
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'SELLER','organization',$2)",
    [seller, orgId],
  );
  const store = (
    await db.query(
      "insert into stores (organization_id, name, status) values ($1,'Boutique facture','active') returning id",
      [orgId],
    )
  ).rows[0].id;
  await db.query(
    "insert into orders (buyer_id, store_id, status, total_cents, address, created_at) values ($1,$2,'delivered',1000000,'{}', date_trunc('month', now()) + interval '1 hour')",
    [buyer, store],
  );
  await db.query(
    "insert into config_rule_versions (rule_key, version, scope, valid_from, status, params, author_id, approved_by, reason) values ('billing.seller', (select coalesce(max(version),0)+1 from config_rule_versions where rule_key='billing.seller'), 'global', now() - interval '1 day', 'active', '{\"monthly_fee_cents\":0,\"commission_percent\":8,\"due_days\":15,\"suspend_after_days\":7}', $1, $1, 'préparation e2e')",
    [admin],
  );
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("contrat, émission des factures, vue du vendeur, paiement enregistré", async ({ browser }) => {
  const adminPage = await (await browser.newContext()).newPage();
  await loginAndEnroll(adminPage, BO, adminEmail);
  await adminPage.goto(`${BO}/fr/facturation`);
  await adminPage.selectOption('select[name="org"]', { label: ORG });
  await adminPage.fill('input[name="reference"]', `C-${tag}`);
  await adminPage.fill('input[name="signed_on"]', "2026-10-01");
  await adminPage.getByRole("button", { name: "Enregistrer le contrat" }).click();
  await expect
    .poll(
      async () =>
        (
          await db.query("select count(*)::int n from seller_contracts where organization_id=$1", [
            orgId,
          ])
        ).rows[0].n,
    )
    .toBe(1);
  // L'action du contrat redirige la page après l'écriture en base : un remplissage trop tôt peut être effacé par ce rechargement.
  // On rejoue donc saisie + clic jusqu'à voir la facture en base ; l'émission est idempotente (une facture par organisation et par mois).
  await expect(async () => {
    await adminPage.fill('input[name="month"]', month);
    await adminPage.getByRole("button", { name: "Émettre les factures du mois" }).click();
    await expect
      .poll(
        async () =>
          (
            await db.query("select count(*)::int n from seller_invoices where organization_id=$1", [
              orgId,
            ])
          ).rows[0].n,
        { message: `émission non effectuée (URL ${adminPage.url()})`, timeout: 4000 },
      )
      .toBe(1);
  }).toPass({ timeout: 30000 });
  await adminPage.reload();
  await expect(adminPage.getByTestId("invoices")).toContainText(ORG);
  const inv = (
    await db.query("select total_cents from seller_invoices where organization_id=$1", [orgId])
  ).rows[0];
  expect(Number(inv.total_cents)).toBe(80000);

  const sellerPage = await (await browser.newContext()).newPage();
  await loginWeb(sellerPage, sellerEmail);
  await sellerPage.goto(`${BASE}/fr/vendeur/factures`);
  await expect(sellerPage.getByTestId("seller-invoices")).toContainText("à payer");

  await adminPage
    .locator("li")
    .filter({ hasText: ORG })
    .locator('input[name="reason"]')
    .fill("virement reçu");
  await adminPage
    .locator("li")
    .filter({ hasText: ORG })
    .getByRole("button", { name: "Marquer payée" })
    .click();
  await expect
    .poll(
      async () =>
        (await db.query("select status from seller_invoices where organization_id=$1", [orgId]))
          .rows[0].status,
    )
    .toBe("paid");
  await sellerPage.goto(`${BASE}/fr/vendeur/factures`);
  await expect(sellerPage.getByTestId("seller-invoices")).toContainText("payée");
});
