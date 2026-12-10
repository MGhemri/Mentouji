import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const adminUrl = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
const dir = import.meta.dirname;
export const migrationsDir = path.resolve(dir, "../migrations");

export const migrationFiles = (): string[] =>
  readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

export type Db = {
  name: string;
  url: string;
  admin: pg.Client; // superuser : contourne la RLS (préparation de fixtures uniquement)
  applyMigrations: (files?: string[]) => Promise<void>;
  drop: () => Promise<void>;
};

/** Crée une base vierge, applique le shim puis les migrations. */
export const createDb = async (opts: { migrate?: boolean; mfa?: boolean } = {}): Promise<Db> => {
  const name = `mentouji_t_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const root = new pg.Client({ connectionString: adminUrl });
  await root.connect();
  await root.query(`create database ${name}`);
  await root.end();
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  await admin.query(readFileSync(path.join(dir, "shim.sql"), "utf8"));
  const applyMigrations = async (files = migrationFiles()) => {
    for (const f of files) await admin.query(readFileSync(path.join(migrationsDir, f), "utf8"));
  };
  if (opts.migrate !== false) {
    await applyMigrations();
    // Les tests fonctionnels simulent un parcours déjà authentifié en MFA, sauf demande contraire.
    if (opts.mfa !== true)
      await admin.query(
        `update public.iam_settings set bool_value = false where key = 'mfa_required_for_internal'`,
      );
  }
  return {
    name,
    url: url.toString(),
    admin,
    applyMigrations,
    drop: async () => {
      await admin.end();
      const r = new pg.Client({ connectionString: adminUrl });
      await r.connect();
      await r.query(`drop database if exists ${name} with (force)`);
      await r.end();
    },
  };
};

export type Q = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

/**
 * Exécute `fn` comme un utilisateur authentifié (rôle SQL `authenticated` + claims JWT),
 * ou comme visiteur anonyme si userId est null. Transaction annulée sauf commit: true.
 */
export const as = async <T>(
  db: Db,
  userId: string | null,
  fn: (q: Q) => Promise<T>,
  opts: { commit?: boolean; aal?: "aal1" | "aal2" } = {},
): Promise<T> => {
  const c = db.admin;
  await c.query("begin");
  try {
    await c.query(`set local role ${userId ? "authenticated" : "anon"}`);
    const claims = userId
      ? { sub: userId, role: "authenticated", aal: opts.aal ?? "aal1" }
      : { role: "anon" };
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const q: Q = async (sql, params) => (await c.query(sql, params)).rows;
    const out = await fn(q);
    await c.query(opts.commit ? "commit" : "rollback");
    return out;
  } catch (e) {
    await c.query("rollback");
    throw e;
  }
};

/** Vrai si l'opération échoue (erreur SQL), comme attendu pour un accès refusé. */
export const denied = async (p: Promise<unknown>): Promise<boolean> => {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
};
export const errorOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "";
  } catch (e) {
    return (e as Error).message;
  }
};

let counter = 0;
export const mkUser = async (
  db: Db,
  label: string,
  meta: Record<string, unknown> = {},
): Promise<string> => {
  const id = randomUUID();
  await db.admin.query(
    "insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)",
    [id, `${label}-${++counter}@example.test`, JSON.stringify(meta)],
  );
  return id;
};
export const mkTerritory = async (db: Db, code: string): Promise<string> =>
  (
    await db.admin.query("insert into territories (code, name) values ($1, $1) returning id", [
      code,
    ])
  ).rows[0].id;
export const mkOrg = async (
  db: Db,
  type: "SELLER" | "BUSINESS" | "LOGISTICS",
  name: string,
  territory: string | null,
  status = "validated",
): Promise<string> =>
  (
    await db.admin.query(
      "insert into organizations (type, name, territory_id, status) values ($1, $2, $3, $4) returning id",
      [type, name, territory, status],
    )
  ).rows[0].id;
export const mkMember = async (
  db: Db,
  user: string,
  org: string,
  status = "active",
): Promise<void> => {
  await db.admin.query(
    "insert into memberships (user_id, organization_id, status) values ($1, $2, $3)",
    [user, org, status],
  );
};
export const mkRole = async (
  db: Db,
  user: string,
  role: string,
  scopeType = "global",
  scopeId: string | null = null,
): Promise<string> =>
  (
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1, $2, $3, $4) returning id",
      [user, role, scopeType, scopeId],
    )
  ).rows[0].id;
/** Fixture : contourne volontairement les triggers de garde (session_replication_role) pour poser un état initial. */
export const mkStore = async (
  db: Db,
  org: string,
  name: string,
  status = "draft",
): Promise<string> => {
  await db.admin.query("begin");
  await db.admin.query("set local session_replication_role = replica");
  const id = (
    await db.admin.query(
      "insert into stores (organization_id, name, status) values ($1, $2, $3) returning id",
      [org, name, status],
    )
  ).rows[0].id;
  await db.admin.query("commit");
  return id;
};

/** Second client indépendant (tests de concurrence). Superutilisateur : appeler `as`-like manuellement. */
export const extraClient = async (db: Db): Promise<pg.Client> => {
  const c = new pg.Client({ connectionString: db.url });
  await c.connect();
  return c;
};
export const mkAssignment = async (db: Db, org: string, user: string): Promise<void> => {
  await db.admin.query(
    "insert into dossier_assignments (organization_id, user_id) values ($1, $2)",
    [org, user],
  );
};
