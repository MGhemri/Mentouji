import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, type Db } from "./helpers";

/** Données de test de préproduction (supabase/seed/staging.sql) : rejouables, cohérentes et utilisables par les vrais parcours. Fictif. */
const seedSql = readFileSync(path.join(import.meta.dirname, "..", "seed", "staging.sql"), "utf8");
const EMAILS = [
  "vendeur1-fictif@example.test",
  "vendeur2-fictif@example.test",
  "acheteur-fictif@example.test",
  "entreprise-fictif@example.test",
  "manager-fictif@example.test",
  "comptable-fictif@example.test",
  "juriste-fictif@example.test",
  "support-fictif@example.test",
  "moderateur-fictif@example.test",
  "commercial-fictif@example.test",
];
let db: Db;
const ids: Record<string, string> = {};
const count = async (sql: string) => Number((await db.admin.query(sql)).rows[0].n);

beforeAll(async () => {
  db = await createDb();
  for (const e of EMAILS) {
    ids[e] = (
      await db.admin.query("insert into auth.users (email) values ($1) returning id", [e])
    ).rows[0].id;
  }
  await db.admin.query(seedSql);
});
afterAll(async () => db.drop());

describe("données de test de préproduction", () => {
  it("parcours complets : commandes à tous les états, avis, questions, appel d'offres, un compte par rôle interne", async () => {
    const statuses = (
      await db.admin.query("select distinct status from orders order by status")
    ).rows.map((r) => r.status);
    expect([...statuses].sort()).toEqual(["delivered", "paid_simulated", "preparing", "shipped"]);
    expect(await count("select count(*) n from orders where payment_mode <> 'simulated'")).toBe(0);
    // Une ligne d'historique par étape atteinte.
    expect(await count("select count(*) n from order_events")).toBe(1 + 2 + 3 + 4 + 4 + 4 + 2);
    expect(await count("select count(*) n from product_reviews")).toBe(3);
    expect(await count("select count(*) n from product_questions where answer is null")).toBe(1);
    expect(await count("select count(*) n from rfqs where status = 'open'")).toBe(1);
    const roles = (
      await db.admin.query(
        "select distinct role::text r from role_assignments where revoked_at is null order by 1",
      )
    ).rows.map((r) => r.r);
    for (const r of [
      "BUYER",
      "BUSINESS_BUYER",
      "SELLER",
      "MANAGER",
      "COMPTABLE",
      "JURISTE",
      "SUPPORT",
      "MODERATEUR",
      "COMMERCIAL",
    ])
      expect(roles).toContain(r);
    expect(roles).not.toContain("ADMIN"); // l'administrateur est créé à part (bootstrap_first_admin)
  });
  it("l'acheteur voit ses commandes, pas celles de l'entreprise ; le vendeur voit celles de sa boutique", async () => {
    const mine = await as(db, ids["acheteur-fictif@example.test"]!, async (q) =>
      Number((await q<{ n: string }>("select count(*) n from orders"))[0]!.n),
    );
    expect(mine).toBe(5);
    const countOrders = (id: string) =>
      as(db, id, async (q) =>
        Number((await q<{ n: string }>("select count(*) n from orders"))[0]!.n),
      );
    expect(await countOrders(ids["vendeur2-fictif@example.test"]!)).toBeGreaterThan(0);
    expect(await countOrders(ids["entreprise-fictif@example.test"]!)).toBe(2);
  });
  it("rejouable sans doublon : un second passage ne change aucun total", async () => {
    const totals = async () => [
      await count("select count(*) n from categories"),
      await count("select count(*) n from stores"),
      await count("select count(*) n from products"),
      await count("select count(*) n from skus"),
      await count("select count(*) n from stock_lots"),
      await count("select count(*) n from delivery_prices"),
      await count("select count(*) n from role_assignments"),
      await count("select count(*) n from orders"),
      await count("select count(*) n from order_events"),
      await count("select count(*) n from product_reviews"),
      await count("select count(*) n from rfq_responses"),
      await count("select count(*) n from memberships"),
      await count("select count(*) n from config_rule_versions where rule_key='stock.reservation'"),
    ];
    const first = await totals();
    await db.admin.query(seedSql);
    expect(await totals()).toEqual(first);
    expect(first.slice(0, 4)).toEqual([4, 4, 5, 8]);
  });
  it("tout est marqué fictif : organisations, boutiques, produits et catégories", async () => {
    expect(
      await count("select count(*) n from organizations where name not like '%(fictif)'"),
    ).toBe(0);
    expect(await count("select count(*) n from stores where name not like '%(fictif)'")).toBe(0);
    expect(await count("select count(*) n from products where name_fr not like '%(fictif)'")).toBe(
      0,
    );
    expect(
      await count("select count(*) n from categories where name_fr not like '%(fictif)'"),
    ).toBe(0);
  });
  it("le catalogue public voit les produits sans connexion ; boutiques sur plusieurs wilayas d'origine", async () => {
    const rows = await as(db, null, async (q) => q("select id from products"));
    expect(rows).toHaveLength(5);
    expect(
      await count("select count(distinct wilaya) n from store_profiles"),
    ).toBeGreaterThanOrEqual(4);
  });
  it("l'acheteur fictif remplit un panier avec un produit public ; l'entreprise fictive accède aux offres Business", async () => {
    const pub = (await db.admin.query("select id from skus where code = 'HUILE-1L-F'")).rows[0].id;
    await as(
      db,
      ids["acheteur-fictif@example.test"]!,
      (q) => q("select cart_set_item($1,2)", [pub]),
      {
        commit: true,
      },
    );
    expect(await count("select count(*) n from cart_items")).toBe(1);
    const biz = (await db.admin.query("select id from skus where code = 'HUILE-5L-F'")).rows[0].id;
    await as(
      db,
      ids["entreprise-fictif@example.test"]!,
      (q) => q("select cart_set_item($1,2)", [biz]),
      {
        commit: true,
      },
    );
    expect(await count("select count(*) n from cart_items")).toBe(2);
  });
  it("prix de livraison publics et Business présents pour chaque boutique", async () => {
    expect(
      await count(
        "select count(*) n from (select owner_id from delivery_prices group by owner_id having count(distinct audience) = 2) t",
      ),
    ).toBe(4);
  });
});

describe("script scripts/seed-staging.mjs : garde-fous et exécution", () => {
  const script = path.join(import.meta.dirname, "..", "..", "scripts", "seed-staging.mjs");
  const run = (env: Record<string, string>) =>
    spawnSync("node", [script], {
      env: { PATH: process.env.PATH ?? "", ...env },
      encoding: "utf8",
    });
  // Version asynchrone : le serveur factice vit dans ce même processus et doit pouvoir répondre pendant l'exécution du script.
  const runAsync = (env: Record<string, string>) =>
    new Promise<{ status: number | null; out: string }>((ok) => {
      const p = spawn("node", [script], { env: { PATH: process.env.PATH ?? "", ...env } });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (out += d));
      p.on("close", (status) => ok({ status, out }));
    });
  const good = {
    MENTOUJI_SEED_TARGET: "staging",
    SUPABASE_URL: "http://127.0.0.1:9",
    SERVICE_ROLE_KEY: "clé-de-test",
    DATABASE_URL: "postgres://u@localhost/x",
    SEED_PASSWORD: "mot-de-passe-de-test-123",
  };
  it("refuse sans drapeau, hors préproduction, sur une base distante ou sans mot de passe", () => {
    for (const bad of [
      { MENTOUJI_SEED_TARGET: "" },
      { MENTOUJI_SEED_TARGET: "production" },
      { SUPABASE_URL: "https://api.mentouji.com" },
      { SUPABASE_URL: "https://api-dev.mentouji.com.evil.example" },
      { DATABASE_URL: "postgres://u@db.exemple.com/x" },
      { SEED_PASSWORD: "court" },
      { SERVICE_ROLE_KEY: "" },
    ]) {
      const r = run({ ...good, ...bad });
      expect(r.status, JSON.stringify(bad)).toBe(2);
      expect(r.stderr).toContain("Refus");
    }
  });
  it("sur cible autorisée : crée les comptes via l'API d'administration puis charge les données, sans afficher le mot de passe", async () => {
    const target = await createDb();
    const uploads: string[] = [];
    const server = createServer(async (req, res) => {
      const body = await new Promise<string>((ok) => {
        let s = "";
        req.on("data", (c) => (s += c));
        req.on("end", () => ok(s));
      });
      if (req.url?.startsWith("/storage/v1/")) {
        uploads.push(req.url);
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
        return;
      }
      const { email } = JSON.parse(body) as { email: string };
      await target.admin.query("insert into auth.users (email) values ($1)", [email]);
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const { port } = server.address() as { port: number };
    try {
      const r = await runAsync({
        ...good,
        SUPABASE_URL: `http://127.0.0.1:${port}`,
        DATABASE_URL: target.url,
      });
      expect(r.status, r.out).toBe(0);
      expect(r.out).not.toContain(good.SEED_PASSWORD);
      expect(Number((await target.admin.query("select count(*) n from products")).rows[0].n)).toBe(
        5,
      );
      // Visuels fictifs : 3 par produit, envoyés au stockage puis enregistrés avec leur taille réelle.
      expect(uploads).toHaveLength(15);
      expect(
        Number(
          (await target.admin.query("select count(*) n from product_photos where size_bytes > 100"))
            .rows[0].n,
        ),
      ).toBe(15);
    } finally {
      server.close();
      await target.drop();
    }
  });
});
