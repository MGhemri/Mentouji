import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, type Db } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/**
 * Sauvegarde ET restauration effectives (pg_dump / psql) : la base restaurée doit être identique en contenu
 * (comptes par table, empreinte du journal d'audit) et conserver RLS, politiques et fonctions utilisables. Données fictives.
 */
let db: Db;
let w: World;
let restoredName = "";
let restored: pg.Client;
const tmp = mkdtempSync(path.join(tmpdir(), "mj-backup-"));
const base = new URL(
  process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres",
);
const env = { ...process.env, PGPASSWORD: decodeURIComponent(base.password) };
const conn = (name: string) => [
  "-h",
  base.hostname,
  "-p",
  base.port || "5432",
  "-U",
  decodeURIComponent(base.username),
  "-d",
  name,
];

const fingerprint = async (c: pg.Client) => {
  const tables = (
    await c.query("select tablename from pg_tables where schemaname in ('public') order by 1")
  ).rows.map((r) => r.tablename as string);
  const counts: Record<string, number> = {};
  for (const t of tables)
    counts[t] = Number((await c.query(`select count(*) n from public."${t}"`)).rows[0].n);
  const audit = (
    await c.query(
      "select md5(string_agg(action || ':' || target_type || ':' || id, ',' order by id)) h from audit_events",
    )
  ).rows[0].h;
  const policies = Number(
    (await c.query("select count(*) n from pg_policies where schemaname='public'")).rows[0].n,
  );
  const rls = Number(
    (
      await c.query(
        "select count(*) n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity",
      )
    ).rows[0].n,
  );
  return { counts, audit, policies, rls };
};

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  await db.admin.query(
    "insert into audit_events (action, target_type) values ('test.sauvegarde','test')",
  );
});
afterAll(async () => {
  await restored?.end();
  if (restoredName) {
    const root = new pg.Client({ connectionString: base.toString() });
    await root.connect();
    await root.query(`drop database if exists ${restoredName}`);
    await root.end();
  }
  await db.drop();
  rmSync(tmp, { recursive: true, force: true });
});

describe("sauvegarde et restauration effectives", () => {
  it("pg_dump puis restauration (psql) dans une base neuve : contenu, audit, RLS et politiques identiques", async () => {
    const dump = path.join(tmp, "backup.sql");
    execFileSync("pg_dump", ["-Fp", "--no-owner", "-f", dump, ...conn(db.name)], { env });
    // Le client pg_dump du poste/runner peut être plus récent que le serveur : on retire les seuls paramètres de session absents du serveur 16.
    const sql = readFileSync(dump, "utf8")
      .split("\n")
      .filter((l) => !/^SET transaction_timeout/.test(l))
      .join("\n");
    expect(sql).toContain("CREATE TABLE public.audit_events");
    writeFileSync(dump, sql);

    restoredName = `${db.name}_restored`;
    const root = new pg.Client({ connectionString: base.toString() });
    await root.connect();
    await root.query(`create database ${restoredName}`);
    await root.end();
    execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", ...conn(restoredName), "-f", dump], {
      env,
    });

    const url = new URL(base.toString());
    url.pathname = `/${restoredName}`;
    restored = new pg.Client({ connectionString: url.toString() });
    await restored.connect();

    const before = await fingerprint(db.admin);
    const after = await fingerprint(restored);
    expect(after).toEqual(before);
    expect(Object.values(before.counts).some((n) => n > 0)).toBe(true);
    expect(before.rls).toBeGreaterThan(10);
  });
  it("la base restaurée reste exploitable : RLS appliquée et fonctions métier opérationnelles", async () => {
    // un acheteur ne voit que ses propres adresses, et une RPC écrit toujours dans la base restaurée
    const restoredDb = { ...db, admin: restored } as Db;
    const id = await as(
      restoredDb,
      w.u.buyer1,
      async (q) =>
        (
          await q<{ id: string }>(
            "select address_upsert('M','Test Fictif','1 rue Fictive','Alger','Alger') id",
          )
        )[0]!.id,
      { commit: true },
    );
    const own = await as(restoredDb, w.u.buyer1, (q) => q("select id from buyer_addresses"));
    const other = await as(restoredDb, w.u.buyer2, (q) => q("select id from buyer_addresses"));
    expect(own.map((r) => (r as { id: string }).id)).toEqual([id]);
    expect(other).toHaveLength(0);
  });
});
