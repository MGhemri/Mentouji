import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

/**
 * Back-office sur la VRAIE pile : un administrateur sans seconde étape est renvoyé vers /mfa (aal1 sans pouvoir),
 * s'inscrit en TOTP, puis (aal2) fait avancer un dossier vendeur jusqu'à « validé » avec motif. Second test : reconnexion,
 * défi TOTP sur le facteur existant. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const API = process.env.API_URL ?? "";
const SERVICE = process.env.SERVICE_ROLE_KEY ?? "";
const DB_URL = process.env.DB_URL ?? "";
const BO = "http://localhost:3001";
const PASSWORD = "Mdp-de-test-" + Date.now();
const email = `admin-ui-${Date.now()}@example.test`;
const ORG = `Dossier test ${randomUUID().slice(0, 6)}`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

const base32 = (s: string): Buffer => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
};
const totp = (secret: string, t = Date.now()): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / 30)));
  const h = createHmac("sha1", base32(secret)).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};
const login = async (page: Page) => {
  await page.goto(`${BO}/fr/connexion`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button:has-text("Se connecter")');
  await page.waitForURL(`${BO}/fr`);
};

let db: pg.Client;
let secret = "";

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
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'ADMIN','global',null)",
    [user],
  );
  await db.query(
    "insert into organizations (type, name, status) values ('SELLER',$1,'submitted')",
    [ORG],
  );
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("administrateur : renvoi vers /mfa, inscription TOTP, puis validation d'un dossier en aal2", async ({
  page,
}) => {
  await login(page);
  await page.goto(`${BO}/fr/dossiers`);
  await expect(page).toHaveURL(`${BO}/fr/mfa`); // aal1 : aucun pouvoir

  await page.getByRole("button", { name: "Activer l'authentification à deux étapes" }).click();
  secret = (await page.getByTestId("mfa-secret").innerText()).trim();
  expect(secret.length).toBeGreaterThan(10);
  await page.fill('input[name="code"]', totp(secret));
  await page.getByRole("button", { name: "Confirmer" }).click();
  await page.waitForURL(`${BO}/fr`);

  await page.goto(`${BO}/fr/dossiers`);
  const row = page.getByTestId("dossiers").locator("> li").filter({ hasText: ORG });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "En examen" }).click();
  // l'étiquette « En examen » est aussi celle du bouton : on attend l'état en base, puis on recharge avant de saisir le motif
  await expect
    .poll(
      async () =>
        (await db.query("select status from organizations where name=$1", [ORG])).rows[0].status,
    )
    .toBe("under_review");
  await page.goto(`${BO}/fr/dossiers`);
  await row.locator('input[name="reason"]').fill("pièces conformes");
  await row.getByRole("button", { name: "Validée" }).click();

  await expect
    .poll(
      async () =>
        (await db.query("select status from organizations where name=$1", [ORG])).rows[0].status,
    )
    .toBe("validated");
  const audit = await db.query(
    "select reason from audit_events where action='organization.status_changed' and details->>'to'='validated' and reason='pièces conformes'",
  );
  expect(audit.rowCount).toBeGreaterThanOrEqual(1);
});

test("reconnexion : défi TOTP sur le facteur existant, mauvais code refusé", async ({ page }) => {
  test.setTimeout(90_000);
  // GoTrue n'accepte pas deux fois le même code : attendre la fenêtre de 30 s suivante.
  const wait = 30_000 - (Date.now() % 30_000) + 500;
  await page.waitForTimeout(wait);
  await login(page);
  await page.goto(`${BO}/fr/dossiers`);
  await expect(page).toHaveURL(`${BO}/fr/mfa`);
  await expect(page.getByTestId("mfa-secret")).toHaveCount(0); // pas de nouvelle inscription : défi seulement
  await page.fill('input[name="code"]', "000000");
  await page.getByRole("button", { name: "Confirmer" }).click();
  await expect(page).toHaveURL(/\/fr\/mfa\?erreur=1/);
  await page.fill('input[name="code"]', totp(secret));
  await page.getByRole("button", { name: "Confirmer" }).click();
  await page.waitForURL(`${BO}/fr`);
  await page.goto(`${BO}/fr/dossiers`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveURL(`${BO}/fr/dossiers`);
});
