import { expect, test } from "@playwright/test";
import pg from "pg";
import { createUser, loginAndEnroll } from "./stack-helpers";

/**
 * Réglages commerciaux sur la VRAIE pile (aal2) : l'administrateur saisit le taux du coût de service B2B, vérifie l'aperçu,
 * publie ; un second changement remplace la version active ; les valeurs invalides sont refusées. Données fictives.
 */
const DB_URL = process.env.DB_URL ?? "";
const BO = "http://localhost:3001";
const email = `set-admin-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
test.beforeAll(async () => {
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  const id = await createUser(email);
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'ADMIN','global',null)",
    [id],
  );
});
test.afterAll(async () => db?.end());

const active = async () =>
  (
    await db.query(
      "select params from config_rule_versions where rule_key = 'billing.business' and status = 'active'",
    )
  ).rows.map((r) => r.params);

test("saisie, aperçu, publication directe puis remplacement", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await loginAndEnroll(page, BO, email);
  await page.goto(`${BO}/fr/reglages`);
  const biz = page.getByTestId("settings-billing.business");

  await biz.locator('input[name="service_fee_percent"]').fill("2,5");
  await biz.locator('input[name="free_purchases"]').fill("3");
  await biz.locator('input[name="due_days"]').fill("15");
  await biz.locator('input[name="reason"]').fill("e2e taux de service");
  await biz.getByRole("button", { name: "Voir l'aperçu" }).click();
  const preview = page.getByTestId("settings-preview");
  await expect(preview).toContainText("2.5");
  expect(await active()).toHaveLength(0); // rien n'est actif avant la publication
  await preview.getByRole("button", { name: "Publier" }).click();
  await expect(page.getByText("Réglage publié")).toBeVisible();
  expect((await active()).map((p) => p.service_fee_percent)).toEqual([2.5]);

  // second changement : l'ancienne version est retirée, une seule version reste active
  await biz.locator('input[name="service_fee_percent"]').fill("3");
  await biz.getByRole("button", { name: "Voir l'aperçu" }).click();
  await page.getByTestId("settings-preview").getByRole("button", { name: "Publier" }).click();
  await expect(page.getByText("Réglage publié")).toBeVisible();
  expect((await active()).map((p) => p.service_fee_percent)).toEqual([3]);

  // valeur invalide refusée, aucune nouvelle version
  const before = (
    await db.query(
      "select count(*)::int n from config_rule_versions where rule_key='billing.business'",
    )
  ).rows[0].n;
  await biz.locator('input[name="service_fee_percent"]').fill("150");
  await biz.getByRole("button", { name: "Voir l'aperçu" }).click();
  await expect(page.getByText("Action refusée")).toBeVisible();
  const after = (
    await db.query(
      "select count(*)::int n from config_rule_versions where rule_key='billing.business'",
    )
  ).rows[0].n;
  expect(after).toBe(before);
  const audit = await db.query(
    "select count(*)::int n from audit_events where action = 'config.status_changed' and details->>'rule_key' = 'billing.business'",
  );
  expect(audit.rows[0].n).toBeGreaterThanOrEqual(3);
});
