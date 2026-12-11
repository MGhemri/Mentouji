import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { createUser, loginAndEnroll } from "./stack-helpers";

/**
 * Logistics sur la VRAIE pile : l'administrateur (aal2) affecte une commande « en préparation » à un prestataire actif ;
 * l'opérateur du prestataire (aal2, autre organisation) fait avancer l'expédition jusqu'à « livrée » ; la commande suit.
 * Un opérateur d'un autre prestataire ne voit pas cette expédition. Données fictives. Exécuté seulement avec E2E_STACK=1.
 */
const DB_URL = process.env.DB_URL ?? "";
const BO = "http://localhost:3001";
const tag = randomUUID().slice(0, 6);
const adminEmail = `log-admin-${Date.now()}@example.test`;
const opEmail = `log-op-${Date.now()}@example.test`;
const otherEmail = `log-other-${Date.now()}@example.test`;

test.skip(!process.env.E2E_STACK || !DB_URL, "nécessite la pile Supabase réelle");
test.describe.configure({ mode: "serial" });

let db: pg.Client;
let orderId = "";

test.beforeAll(async () => {
  const admin = await createUser(adminEmail);
  const op = await createUser(opEmail);
  const other = await createUser(otherEmail);
  const buyer = await createUser(`log-buyer-${Date.now()}@example.test`);
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // préparation uniquement
  await db.query(
    "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'ADMIN','global',null)",
    [admin],
  );
  const sorg = (
    await db.query(
      "insert into organizations (type, name, status) values ('SELLER',$1,'validated') returning id",
      [`Vendeur log ${tag}`],
    )
  ).rows[0].id;
  const store = (
    await db.query(
      "insert into stores (organization_id, name, status) values ($1,'Boutique log','active') returning id",
      [sorg],
    )
  ).rows[0].id;
  orderId = (
    await db.query(
      "insert into orders (buyer_id, store_id, status, total_cents, address) values ($1,$2,'preparing',5000,'{}') returning id",
      [buyer, store],
    )
  ).rows[0].id;
  for (const [user, name] of [
    [op, `Transporteur ${tag}`],
    [other, `Autre transporteur ${tag}`],
  ] as const) {
    const org = (
      await db.query(
        "insert into organizations (type, name, status) values ('LOGISTICS',$1,'validated') returning id",
        [name],
      )
    ).rows[0].id;
    await db.query(
      "insert into memberships (user_id, organization_id, status, is_owner) values ($1,$2,'active',true)",
      [user, org],
    );
    await db.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'LOGISTICS_OPERATOR','organization',$2)",
      [user, org],
    );
    await db.query(
      "insert into logistics_providers (organization_id, name, status) values ($1,$2,'active')",
      [org, name],
    );
  }
  await db.query("commit");
});
test.afterAll(async () => db?.end());

test("affectation par l'administration, progression par l'opérateur, commande livrée", async ({
  browser,
}) => {
  const adminPage = await (await browser.newContext()).newPage();
  await loginAndEnroll(adminPage, BO, adminEmail);
  await adminPage.goto(`${BO}/fr/expeditions`);
  await adminPage.selectOption('select[name="order"]', orderId);
  await adminPage.selectOption('select[name="provider"]', { label: `Transporteur ${tag}` });
  await adminPage.fill('input[name="reason"]', "affectation de test");
  await adminPage.getByRole("button", { name: "Affecter au prestataire" }).click();
  await expect
    .poll(
      async () =>
        (await db.query("select count(*)::int n from shipments where order_id=$1", [orderId]))
          .rows[0].n,
    )
    .toBe(1);

  const opPage = await (await browser.newContext()).newPage();
  await loginAndEnroll(opPage, BO, opEmail);
  await opPage.goto(`${BO}/fr/expeditions`);
  const list = opPage.getByTestId("shipments");
  await expect(list).toContainText("Affectée");
  for (const [button, status] of [
    ["Prise en charge", "picked_up"],
    ["En transit", "in_transit"],
    ["Livrée", "delivered"],
  ] as const) {
    await list.getByRole("button", { name: button }).click();
    await expect
      .poll(
        async () =>
          (await db.query("select status from shipments where order_id=$1", [orderId])).rows[0]
            .status,
      )
      .toBe(status);
    await opPage.goto(`${BO}/fr/expeditions`);
  }
  expect((await db.query("select status from orders where id=$1", [orderId])).rows[0].status).toBe(
    "delivered",
  );
  expect(
    (
      await db.query(
        "select count(*)::int n from shipment_events e join shipments s on s.id=e.shipment_id where s.order_id=$1",
        [orderId],
      )
    ).rows[0].n,
  ).toBe(4);
});

test("un opérateur d'un autre prestataire ne voit pas l'expédition", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await loginAndEnroll(page, BO, otherEmail);
  await page.goto(`${BO}/fr/expeditions`);
  await expect(page.getByTestId("shipments")).not.toContainText("Affectée");
  await expect(page.getByTestId("shipments").locator("li")).toHaveCount(0);
});
