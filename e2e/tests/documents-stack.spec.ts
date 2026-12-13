import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { createUser, loginAndEnroll } from "./stack-helpers";

/**
 * Revue des justificatifs côté back-office sur la VRAIE pile (admin en aal2) : un refus exige un motif, une acceptation est
 * journalisée. Les métadonnées sont préparées en SQL (le dépôt réel du fichier est couvert par auth-stack). Données fictives.
 */
const DB_URL = process.env.DB_URL ?? "";
const BO = "http://localhost:3001";
const tag = randomUUID().slice(0, 6);
const ORG = `Dossier docs ${tag}`;
const adminEmail = `doc-admin-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
const docIds: string[] = [];

test.beforeAll(async () => {
  const admin = await createUser(adminEmail);
  const owner = await createUser(`doc-owner-${Date.now()}@example.test`);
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
      "insert into organizations (type, name, status) values ('SELLER',$1,'submitted') returning id",
      [ORG],
    )
  ).rows[0].id;
  for (const kind of ["identity", "registration"]) {
    const id = randomUUID();
    docIds.push(id);
    await db.query(
      "insert into dossier_documents (id, organization_id, kind, storage_path, mime_type, size_bytes, sha256, uploaded_by) values ($1,$2,$3,$4,'application/pdf',100,$5,$6)",
      [id, org, kind, `${org}/${id}`, "a".repeat(64), owner],
    );
  }
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("revue : refus sans motif impossible, refus motivé, acceptation journalisée", async ({
  page,
}) => {
  await loginAndEnroll(page, BO, adminEmail);
  await page.goto(`${BO}/fr/dossiers`);
  const row = page.getByTestId("dossiers").locator("> li").filter({ hasText: ORG });
  await expect(row).toBeVisible();
  const [identity, registration] = docIds as [string, string];
  const statusOf = async (id: string) =>
    (await db.query("select status from dossier_documents where id=$1", [id])).rows[0].status;
  const doc = (kind: string) =>
    page
      .getByTestId("dossiers")
      .locator("> li")
      .filter({ hasText: ORG })
      .getByTestId("dossier-docs")
      .locator("> li")
      .filter({ hasText: kind });

  // refus sans motif : la base le refuse, le statut ne change pas
  await doc("identity").getByRole("button", { name: "Refuser le document" }).click();
  await page.waitForURL(/erreur=1/);
  expect(await statusOf(identity)).toBe("pending");

  // refus motivé, puis acceptation de l'autre document
  await page.goto(`${BO}/fr/dossiers`);
  await doc("identity").locator('input[name="reason"]').fill("pièce illisible");
  await doc("identity").getByRole("button", { name: "Refuser le document" }).click();
  await expect.poll(() => statusOf(identity)).toBe("rejected");
  await page.goto(`${BO}/fr/dossiers`);
  await doc("registration").getByRole("button", { name: "Accepter le document" }).click();
  await expect.poll(() => statusOf(registration)).toBe("accepted");
  const audit = await db.query(
    "select count(*)::int n from audit_events where action='document.reviewed' and target_id = any($1)",
    [docIds],
  );
  expect(audit.rows[0].n).toBe(2);
});
