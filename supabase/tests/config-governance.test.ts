import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb, mkUser, mkRole } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Gouvernance des réglages : publication directe, manager (global) et administrateur. Données fictives. */
let db: Db;
let w: World;
let manager: string;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  manager = await mkUser(db, "manager-global");
  await mkRole(db, manager, "MANAGER");
});
afterAll(async () => db.drop());

const opts = { commit: true, aal: "aal2" } as const;
const draft = (u: string, key: string, params = '{"x":1}') =>
  as(
    db,
    u,
    async (q) =>
      (
        await q<{ v: number }>(
          "select config_create_draft($1,'global',null,0,'2026-01-01',null,$2::jsonb,'test') v",
          [key, params],
        )
      )[0]!.v,
    opts,
  );
const publish = (u: string, key: string, v: number) =>
  as(db, u, (q) => q("select config_set_status($1,$2,'active','publication')", [key, v]), opts);

describe("gouvernance des réglages", () => {
  it("le manager (global) prépare et publie seul une règle, y compris financière ; l'aperçu montre l'effet", async () => {
    const v1 = await draft(manager, "finance.gov_rate", '{"rate":8,"days":15}');
    await publish(manager, "finance.gov_rate", v1);
    const v2 = await draft(manager, "finance.gov_rate", '{"rate":7,"days":15}');
    const prev = await as(
      db,
      manager,
      async (q) =>
        (
          await q<{
            p: { conflict: boolean; replaces: { version: number }; changed_params: string[] };
          }>("select config_preview('finance.gov_rate',$1) p", [v2])
        )[0]!.p,
      opts,
    );
    expect(prev.conflict).toBe(true);
    expect(prev.replaces.version).toBe(v1);
    expect(prev.changed_params).toEqual(["rate"]);
    // conflit : le précédent doit d'abord être retiré, puis la nouvelle version est publiée
    expect(await errorOf(publish(manager, "finance.gov_rate", v2))).toMatch(/Conflit/);
    await as(
      db,
      manager,
      (q) => q("select config_set_status('finance.gov_rate',$1,'retired','remplacée')", [v1]),
      opts,
    );
    await publish(manager, "finance.gov_rate", v2);
    // réversible : retour arrière = nouvelle version
    const back = await as(
      db,
      manager,
      async (q) =>
        (
          await q<{ v: number }>("select config_rollback('finance.gov_rate',$1,'retour') v", [v1])
        )[0]!.v,
      opts,
    );
    expect(back).toBeGreaterThan(v2);
  });

  it("le manager territorial (non global), le commercial et le vendeur restent sans droit de configuration", async () => {
    for (const u of [w.u.managerT1, w.u.commercialT1, w.u.sellerA]) {
      expect(await denied(draft(u, "test.deny")), u).toBe(true);
    }
  });

  it("l'administrateur seul nomme un manager ; le manager nomme les commerciaux mais ni manager ni administrateur", async () => {
    const t = await mkUser(db, "futur-manager");
    const c = await mkUser(db, "futur-commercial");
    const g = (u: string, target: string, role: string) =>
      as(
        db,
        u,
        (q) => q(`select grant_role($1,'${role}','global',null,'nomination')`, [target]),
        opts,
      );
    expect(await errorOf(g(manager, t, "MANAGER"))).toMatch(/administrateur/);
    expect(await errorOf(g(manager, t, "ADMIN"))).toMatch(/administrateur/);
    expect(await errorOf(g(manager, t, "SELLER"))).toMatch(/équipe/);
    await g(manager, c, "COMMERCIAL");
    await g(w.u.admin, t, "MANAGER");
    // retrait : le manager retire un commercial, pas un manager
    const ids = await db.admin.query(
      "select id, role from role_assignments where user_id = any($1) and revoked_at is null and role in ('MANAGER','COMMERCIAL')",
      [[t, c]],
    );
    const idOf = (r: string) => ids.rows.find((x) => x.role === r).id;
    const rev = (u: string, id: string) =>
      as(db, u, (q) => q("select revoke_role($1,'fin de mission')", [id]), opts);
    expect(await errorOf(rev(manager, idOf("MANAGER")))).toMatch(/équipe/);
    expect(await errorOf(rev(manager, idOf("COMMERCIAL")))).toBe("");
  });

  it("l'administrateur conserve l'accès à tous les réglages", async () => {
    const v = await draft(w.u.admin, "test.admin_all");
    await publish(w.u.admin, "test.admin_all", v);
    expect(v).toBe(1);
  });
});

describe("publication atomique", () => {
  it("config_publish retire la version active remplacée et active la nouvelle en une transaction, avec motif", async () => {
    const v1 = await draft(manager, "billing.test_pub", '{"p":1}');
    await as(
      db,
      manager,
      (q) => q("select config_publish('billing.test_pub',$1,'première')", [v1]),
      opts,
    );
    const v2 = await draft(manager, "billing.test_pub", '{"p":2}');
    expect(
      await errorOf(
        as(db, manager, (q) => q("select config_publish('billing.test_pub',$1,'')", [v2]), opts),
      ),
    ).toMatch(/Motif/);
    await as(
      db,
      manager,
      (q) => q("select config_publish('billing.test_pub',$1,'hausse')", [v2]),
      opts,
    );
    const st = await db.admin.query(
      "select version, status from config_rule_versions where rule_key='billing.test_pub' order by version",
    );
    expect(st.rows).toEqual([
      { version: v1, status: "retired" },
      { version: v2, status: "active" },
    ]);
    expect(
      await denied(
        as(
          db,
          w.u.sellerA,
          (q) => q("select config_publish('billing.test_pub',$1,'x')", [v2]),
          opts,
        ),
      ),
    ).toBe(true);
  });
});
