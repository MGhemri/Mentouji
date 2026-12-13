import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Moteur de configuration versionné et feature flags (E2.0). Valeurs fictives de test uniquement. */
let db: Db;
let w: World;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

const opts = { commit: true, aal: "aal2" } as const;
const draft = (
  u: string,
  key: string,
  scope = "global",
  ref: string | null = null,
  prio = 0,
  params = '{"x":1}',
  from = "2026-01-01",
  to: string | null = null,
) =>
  as(
    db,
    u,
    async (q) =>
      (
        await q<{ v: number }>("select config_create_draft($1,$2,$3,$4,$5,$6,$7::jsonb,'test') v", [
          key,
          scope,
          ref,
          prio,
          from,
          to,
          params,
        ])
      )[0]!.v,
    opts,
  );
const setStatus = (u: string, key: string, v: number, to: string) =>
  as(db, u, (q) => q("select config_set_status($1,$2,$3,'test')", [key, v, to]), opts);
const resolve = async (key: string, at: string, ctx: object = {}) =>
  (
    await db.admin.query(
      "select version, params from config_resolve($1, $2::timestamptz, $3::jsonb)",
      [key, at, JSON.stringify(ctx)],
    )
  ).rows[0];

describe("configuration versionnée : droits et publication directe", () => {
  it("seuls les rôles autorisés créent une version ; manager, commercial, vendeur, acheteur refusés", async () => {
    for (const u of [w.u.managerT1, w.u.commercialT1, w.u.sellerA, w.u.buyer1, w.u.bizX]) {
      expect(await denied(draft(u, "test.denied")), u).toBe(true);
    }
    expect(
      await denied(
        as(db, null, (q) =>
          q("select config_create_draft('a.b','global',null,0,now(),null,'{}','x')"),
        ),
      ),
    ).toBe(true);
  });
  it("publication directe : l'auteur active sa propre version (journalisé, motif obligatoire), un retour arrière reste une nouvelle version", async () => {
    const v = await draft(w.u.admin, "test.double");
    await setStatus(w.u.admin, "test.double", v, "active");
    expect((await resolve("test.double", "2026-06-01")).version).toBe(v);
    const audit = await db.admin.query(
      "select count(*)::int n from audit_events where action='config.status_changed' and details->>'rule_key'='test.double'",
    );
    expect(audit.rows[0].n).toBe(1);
    expect(
      await denied(
        as(
          db,
          w.u.admin,
          (q) => q("select config_set_status('test.double',$1,'retired','')", [v]),
          opts,
        ),
      ),
    ).toBe(true);
  });
  it("règles financières : permissions finance séparées, retirables sans casser la configuration générale", async () => {
    const v = await draft(w.u.admin, "finance.test_rate");
    await db.admin.query(
      "delete from role_permissions where role='ADMIN' and permission='finance.config.approve'",
    );
    expect(await denied(setStatus(w.u.admin2, "finance.test_rate", v, "active"))).toBe(true);
    // la configuration non financière reste gérable
    const v2 = await draft(w.u.admin, "test.other");
    expect(v2).toBe(1);
    await db.admin.query(
      "insert into role_permissions (role, permission) values ('ADMIN','finance.config.approve')",
    );
  });
  it("MFA : avec l'exigence activée, un administrateur en aal1 ne peut rien gérer", async () => {
    const mfa =
      "update public.iam_settings set bool_value = $1 where key = 'mfa_required_for_internal'";
    await db.admin.query(mfa, [true]);
    try {
      const call = (aal: "aal1" | "aal2") =>
        as(
          db,
          w.u.admin,
          (q) => q("select config_create_draft('t.mfa','global',null,0,now(),null,'{}','x')"),
          { aal },
        );
      expect(await denied(call("aal1"))).toBe(true);
      expect(await denied(call("aal2"))).toBe(false);
    } finally {
      await db.admin.query(mfa, [false]);
    }
  });
  it("motif obligatoire et transitions illégales refusées", async () => {
    const v = await draft(w.u.admin, "test.trans");
    expect(
      await denied(
        as(
          db,
          w.u.admin,
          (q) => q("select config_set_status('test.trans',$1,'validated','')", [v]),
          opts,
        ),
      ),
    ).toBe(true);
    await setStatus(w.u.admin, "test.trans", v, "retired");
    expect(await errorOf(setStatus(w.u.admin2, "test.trans", v, "active"))).toMatch(/interdite/);
  });
});

describe("configuration versionnée : versions, conflits, résolution", () => {
  it("une version est immuable ; la suppression est interdite", async () => {
    expect(
      await denied(
        db.admin.query(
          "update config_rule_versions set params='{\"x\":2}' where rule_key='test.double'",
        ),
      ),
    ).toBe(true);
    expect(
      await denied(db.admin.query("delete from config_rule_versions where rule_key='test.double'")),
    ).toBe(true);
  });
  it("conflit : même clé, portée, priorité et période chevauchante refusé ; priorité distincte acceptée", async () => {
    const a = await draft(w.u.admin, "test.conflict", "global", null, 5);
    await setStatus(w.u.admin, "test.conflict", a, "validated");
    await setStatus(w.u.admin2, "test.conflict", a, "active");
    const b = await draft(w.u.admin, "test.conflict", "global", null, 5);
    await setStatus(w.u.admin, "test.conflict", b, "validated");
    expect(await errorOf(setStatus(w.u.admin2, "test.conflict", b, "active"))).toMatch(/Conflit/);
    const c = await draft(w.u.admin, "test.conflict", "global", null, 6, '{"x":9}');
    await setStatus(w.u.admin, "test.conflict", c, "validated");
    await setStatus(w.u.admin2, "test.conflict", c, "active");
    expect((await resolve("test.conflict", "2026-06-01")).params).toEqual({ x: 9 });
  });
  it("résolution : priorité, portée la plus spécifique, période de validité, contexte", async () => {
    const mk = async (
      scope: string,
      ref: string | null,
      x: number,
      from = "2026-01-01",
      to: string | null = null,
    ) => {
      const v = await draft(
        w.u.admin,
        "test.scope",
        scope,
        ref,
        0,
        JSON.stringify({ x }),
        from,
        to,
      );
      await setStatus(w.u.admin, "test.scope", v, "validated");
      await setStatus(w.u.admin2, "test.scope", v, "active");
    };
    await mk("global", null, 1);
    await mk("b2b", null, 2);
    await mk("category", "miel", 3);
    await mk("seller", "s1", 4);
    const x = async (ctx: object, at = "2026-06-01") =>
      (await resolve("test.scope", at, ctx))?.params?.x;
    expect(await x({})).toBe(1);
    expect(await x({ segment: "b2b" })).toBe(2);
    expect(await x({ segment: "b2b", category: "miel" })).toBe(3);
    expect(await x({ segment: "b2b", category: "miel", seller: "s1" })).toBe(4);
    expect(await x({ category: "autre" })).toBe(1);
    expect((await resolve("test.scope", "2025-01-01")).version).toBeNull();
  });
  it("retour arrière = nouvelle version dérivée ; l'historique est conservé ; tout est audité", async () => {
    const before = Number(
      (
        await db.admin.query(
          "select count(*) n from config_rule_versions where rule_key='test.conflict'",
        )
      ).rows[0].n,
    );
    const v = (
      await as(
        db,
        w.u.admin,
        (q) => q<{ v: number }>("select config_rollback('test.conflict',1,'retour') v"),
        opts,
      )
    )[0]!.v;
    expect(v).toBe(before + 1);
    const row = (
      await db.admin.query(
        "select status, derived_from from config_rule_versions where rule_key='test.conflict' and version=$1",
        [v],
      )
    ).rows[0];
    expect(row).toEqual({ status: "draft", derived_from: 1 });
    expect(
      Number(
        (await db.admin.query("select count(*) n from audit_events where action like 'config.%'"))
          .rows[0].n,
      ),
    ).toBeGreaterThan(5);
  });
  it("la résolution est réservée au serveur : un acheteur, un vendeur ou un admin authentifié ne lit pas les taux", async () => {
    for (const u of [w.u.buyer1, w.u.sellerA, w.u.admin]) {
      expect(
        await denied(
          as(db, u, (q) => q("select * from config_resolve('test.scope', now(), '{}')"), {
            aal: "aal2",
          }),
        ),
        u,
      ).toBe(true);
    }
    expect(await as(db, w.u.buyer1, (q) => q("select * from config_rule_versions"))).toHaveLength(
      0,
    );
  });
});

describe("feature flags", () => {
  it("défaut sûr : désactivé, y compris pour un drapeau inconnu", async () => {
    const f = async (flag: string, ctx = {}) =>
      (
        await as(db, w.u.buyer1, (q) =>
          q<{ e: boolean }>("select feature_enabled($1,$2::jsonb) e", [flag, JSON.stringify(ctx)]),
        )
      )[0]!.e;
    expect(await f("logistics.multi_store.b2c")).toBe(false);
    expect(await f("inconnu.flag")).toBe(false);
  });
  it("activation par l'administration avec motif ; surcharge par zone ; refus pour les autres rôles", async () => {
    expect(
      await denied(
        as(
          db,
          w.u.managerT1,
          (q) => q("select set_feature_flag('business.quotes', true, null, null, 'x')"),
          opts,
        ),
      ),
    ).toBe(true);
    await as(
      db,
      w.u.admin,
      (q) => q("select set_feature_flag('business.quotes', true, 'zone', 'T1', 'pilote')"),
      opts,
    );
    const f = async (ctx: object) =>
      (
        await as(db, w.u.buyer1, (q) =>
          q<{ e: boolean }>("select feature_enabled('business.quotes',$1::jsonb) e", [
            JSON.stringify(ctx),
          ]),
        )
      )[0]!.e;
    expect(await f({ zone: "T1" })).toBe(true);
    expect(await f({ zone: "T2" })).toBe(false);
    expect(
      await denied(
        as(
          db,
          w.u.admin,
          (q) => q("select set_feature_flag('business.quotes', true, null, null, '')"),
          opts,
        ),
      ),
    ).toBe(true);
  });
});
