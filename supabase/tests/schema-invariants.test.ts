import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PERMISSIONS, ROLES } from "@mentouji/domain";
import { type Db, as, createDb, migrationFiles, mkUser } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
afterAll(async () => {
  await db.drop();
});

describe("invariants du schéma", () => {
  it("l'enum SQL app_role correspond exactement aux six rôles du domaine TypeScript", async () => {
    const rows = (await db.admin.query("select unnest(enum_range(null::app_role))::text as r"))
      .rows;
    expect(rows.map((r) => r.r).sort()).toEqual([...ROLES].sort());
  });
  it("les permissions SQL correspondent exactement aux clés du domaine", async () => {
    const rows = (await db.admin.query("select key from permissions")).rows;
    expect(rows.map((r) => r.key).sort()).toEqual([...PERMISSIONS].sort());
  });
  it("BUYER n'a aucune permission de gestion; les seules permissions financières sont celles de configuration (finance.config.*), réservées à ADMIN et MANAGER", async () => {
    const buyer = (await db.admin.query("select * from role_permissions where role = 'BUYER'"))
      .rows;
    expect(buyer).toHaveLength(0);
    const fin = (
      await db.admin.query(
        "select distinct p.key, rp.role::text from permissions p left join role_permissions rp on rp.permission = p.key where p.key like 'finance%' order by 1",
      )
    ).rows;
    expect(fin).toEqual([
      { key: "finance.config.approve", role: "ADMIN" },
      { key: "finance.config.approve", role: "MANAGER" },
      { key: "finance.config.prepare", role: "ADMIN" },
      { key: "finance.config.prepare", role: "MANAGER" },
    ]);
  });
  it("seuls ADMIN et MANAGER détiennent role.assign et config.manage ; MANAGER et ADMIN ne se créent que par ADMIN (role.assign.privileged)", async () => {
    const rows = (
      await db.admin.query(
        "select distinct role::text from role_permissions where permission in ('role.assign','config.manage') order by 1",
      )
    ).rows;
    expect(rows.map((r) => r.role)).toEqual(["ADMIN", "MANAGER"]);
    const priv = (
      await db.admin.query(
        "select distinct role::text from role_permissions where permission = 'role.assign.privileged'",
      )
    ).rows;
    expect(priv.map((r) => r.role)).toEqual(["ADMIN"]);
  });
  it("toutes les tables du schéma public ont la RLS activée", async () => {
    const rows = (
      await db.admin.query(
        "select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity",
      )
    ).rows;
    expect(rows).toEqual([]);
  });
  it("anon n'a accès en lecture qu'à la boutique et au catalogue publié; aucune écriture pour anon", async () => {
    const rows = (
      await db.admin.query(
        "select table_name, privilege_type from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'",
      )
    ).rows;
    // Lecture publique : boutiques, détails des produits publiés, profil public des boutiques actives (histoire, origine, labels : jamais le téléphone) et catalogue publié, jamais d'écriture.
    expect(rows.map((r) => `${r.table_name}:${r.privilege_type}`).sort()).toEqual([
      "categories:SELECT",
      "category_attributes:SELECT",
      "communes:SELECT",
      "product_attribute_values:SELECT",
      "product_details:SELECT",
      "product_photos:SELECT",
      "products:SELECT",
      "skus:SELECT",
      "store_profiles:SELECT",
      "stores:SELECT",
      "wilayas:SELECT",
    ]);
  });
  it("authenticated n'a aucun DELETE/TRUNCATE et aucune écriture sur les tables sensibles", async () => {
    const rows = (
      await db.admin.query(
        "select table_name, privilege_type from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public'",
      )
    ).rows;
    expect(
      rows.filter((r) =>
        ["DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"].includes(r.privilege_type),
      ),
    ).toEqual([]);
    const sensitive = [
      "role_assignments",
      "audit_events",
      "role_permissions",
      "permissions",
      "iam_settings",
      "memberships",
      "organizations",
    ];
    expect(
      rows.filter((r) => sensitive.includes(r.table_name) && r.privilege_type !== "SELECT"),
    ).toEqual([]);
    expect(rows.some((r) => r.table_name === "iam_settings")).toBe(false);
  });
  it("seule iam.org_validated est exécutable par anon (visibilité publique des boutiques); bootstrap_first_admin par personne", async () => {
    const rows = (
      await db.admin.query(
        `select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public','iam')
         and (has_function_privilege('anon', p.oid, 'execute'))`,
      )
    ).rows;
    // Aides de politiques RLS (lecture publique du catalogue) et liste des boutiques mises en avant (tri public du
    // catalogue, ne révèle que des boutiques déjà publiques) : seules fonctions exécutables par anon, sans effet de bord.
    expect(rows.map((r) => (r as { fn: string }).fn).sort()).toEqual([
      "iam.audience_allows",
      "iam.buyer_kind",
      "iam.org_validated",
      "iam.product_public",
      "public.featured_store_ids",
    ]);
    const boot = (
      await db.admin.query(
        `select has_function_privilege('authenticated','iam.bootstrap_first_admin(uuid)','execute') a,
              has_function_privilege('anon','iam.bootstrap_first_admin(uuid)','execute') b`,
      )
    ).rows[0];
    expect(boot).toEqual({ a: false, b: false });
  });
  it("les fonctions SECURITY DEFINER fixent leur search_path", async () => {
    const rows = (
      await db.admin.query(
        `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public','iam') and p.prosecdef and not coalesce(p.proconfig::text, '') like '%search_path%'`,
      )
    ).rows;
    expect(rows).toEqual([]);
  });
});

describe("migrations", () => {
  it("s'appliquent sur base vierge (déjà exercé) et sont horodatées dans l'ordre", () => {
    const files = migrationFiles();
    expect(files.length).toBeGreaterThanOrEqual(3);
    expect(files).toEqual([...files].sort());
  });
  it("mise à niveau : des données créées après la première migration survivent aux suivantes", async () => {
    const up = await createDb({ migrate: false });
    try {
      const [first, ...rest] = migrationFiles();
      await up.applyMigrations([first!]);
      await up.admin.query("insert into territories (code, name) values ('UP', 'Upgrade')");
      await up.applyMigrations(rest);
      const rows = (await up.admin.query("select code from territories")).rows;
      expect(rows).toEqual([{ code: "UP" }]);
      const u = await mkUser(up, "upgrade");
      const roles = (
        await up.admin.query("select role from role_assignments where user_id = $1", [u])
      ).rows;
      expect(roles).toEqual([{ role: "BUYER" }]);
    } finally {
      await up.drop();
    }
  });
});

describe("MFA des rôles internes (IAM-03)", () => {
  it("sans MFA (aal1) un admin n'a aucun droit; avec aal2 il les retrouve", async () => {
    const m = await createDb({ mfa: true });
    try {
      const admin = await mkUser(m, "admin");
      await m.admin.query("insert into role_assignments (user_id, role) values ($1, 'ADMIN')", [
        admin,
      ]);
      const comm = await mkUser(m, "buyer");
      await m.admin.query("insert into territories (code, name) values ('Z','Z')");
      expect(await as(m, admin, (q) => q("select id from profiles"), { aal: "aal1" })).toHaveLength(
        1,
      ); // seulement le sien
      expect(await as(m, admin, (q) => q("select id from profiles"), { aal: "aal2" })).toHaveLength(
        2,
      ); // + comm
      expect(comm).toBeTruthy();
    } finally {
      await m.drop();
    }
  });
});
