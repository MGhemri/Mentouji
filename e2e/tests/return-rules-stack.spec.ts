import { expect, test } from "@playwright/test";
import pg from "pg";
import { createUser, loginAndEnroll } from "./stack-helpers";

/**
 * Règles de retour au back-office sur la VRAIE pile (aal2) : brouillon B2B, validation, refus de l'auto-approbation
 * (double validation), activation par un second administrateur, retrait. Données fictives.
 */
const DB_URL = process.env.DB_URL ?? "";
const BO = "http://localhost:3001";
const a1 = `rr-admin1-${Date.now()}@example.test`;
const a2 = `rr-admin2-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
test.beforeAll(async () => {
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  for (const email of [a1, a2]) {
    const id = await createUser(email);
    await db.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'ADMIN','global',null)",
      [id],
    );
  }
});
test.afterAll(async () => db?.end());

test("brouillon, auto-approbation refusée, activation par un second administrateur, retrait", async ({
  browser,
}) => {
  const p1 = await (await browser.newContext()).newPage();
  await loginAndEnroll(p1, BO, a1);
  await p1.goto(`${BO}/fr/regles-retours`);
  await p1.selectOption('select[name="scope"]', "b2b");
  await p1.fill('input[name="window_days"]', "13");
  await p1.fill('input[name="reason"]', "e2e règle B2B");
  await p1.getByRole("button", { name: "Créer un brouillon" }).click();
  const row = p1.getByTestId("return-rules").locator("li").filter({ hasText: '"window_days":13' });
  await expect(row).toContainText("draft");
  await row.getByRole("button", { name: "Valider" }).click();
  await expect(row).toContainText("validated");
  // l'auteur ne peut pas activer sa propre règle
  await row.getByRole("button", { name: "Activer" }).click();
  await expect(p1.getByText("Action refusée")).toBeVisible();
  await expect(row).toContainText("validated");

  const p2 = await (await browser.newContext()).newPage();
  await loginAndEnroll(p2, BO, a2);
  await p2.goto(`${BO}/fr/regles-retours`);
  const row2 = p2.getByTestId("return-rules").locator("li").filter({ hasText: '"window_days":13' });
  await row2.getByRole("button", { name: "Activer" }).click();
  await expect(row2).toContainText("active");
  await row2.getByRole("button", { name: "Retirer" }).click();
  await expect(row2).toContainText("retired");
  const audit = await db.query(
    "select count(*)::int n from audit_events where action = 'config.draft_created' and reason = 'e2e règle B2B'",
  );
  expect(audit.rows[0].n).toBe(1);
});
