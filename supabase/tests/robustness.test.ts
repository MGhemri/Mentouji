import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { type Db, createDb, extraClient, mkMember, mkUser } from "./helpers";
import { type World, buildWorld } from "./fixtures";

let db: Db;
let w: World;
const pool: pg.Client[] = [];
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  for (let i = 0; i < 20; i++) pool.push(await extraClient(db));
});
afterAll(async () => {
  await Promise.all(pool.map((c) => c.end()));
  await db.drop();
});

/** Une transaction complète (begin … commit) sur une connexion dédiée, comme un appel d'API. */
const tx = async (
  c: pg.Client,
  user: string,
  sql: string,
  params: unknown[] = [],
  aal: "aal1" | "aal2" = "aal2",
): Promise<{ ok: true; rows: Record<string, unknown>[] } | { ok: false; message: string }> => {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user, role: "authenticated", aal }),
    ]);
    const r = await c.query(sql, params);
    await c.query("commit");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("rollback");
    return { ok: false, message: (e as Error).message };
  }
};
const count = async (sql: string, params: unknown[] = []) =>
  Number((await db.admin.query(sql, params)).rows[0].n);

describe("concurrence : attributions et retraits de rôles", () => {
  it("30 attributions simultanées du même rôle : une seule attribution active, une seule trace d'audit", async () => {
    const target = await mkUser(db, "cible");
    const res = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        tx(
          pool[i % pool.length]!,
          w.u.admin,
          "select public.grant_role($1, 'MANAGER', 'territory', $2, 'concurrence')",
          [target, w.t1],
        ),
      ),
    );
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(
      await count(
        "select count(*) n from role_assignments where user_id = $1 and role = 'MANAGER' and revoked_at is null",
        [target],
      ),
    ).toBe(1);
    expect(
      await count(
        "select count(*) n from audit_events where action = 'role.granted' and details->>'user' = $1",
        [target],
      ),
    ).toBe(1);
  });

  it("20 retraits simultanés de la même attribution : un seul réussit, un seul audit", async () => {
    const target = await mkUser(db, "cible2");
    const id = (
      await db.admin.query(
        "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'MANAGER','territory',$2) returning id",
        [target, w.t2],
      )
    ).rows[0].id as string;
    const res = await Promise.all(
      pool.map((c) => tx(c, w.u.admin, "select public.revoke_role($1, 'concurrence')", [id])),
    );
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(
      await count(
        "select count(*) n from audit_events where action = 'role.revoked' and target_id = $1",
        [id],
      ),
    ).toBe(1);
  });
});

describe("concurrence : transitions de dossier", () => {
  it("validation et rejet simultanés : un seul gagne, l'état final correspond à l'unique audit", async () => {
    const org = (
      await db.admin.query(
        "insert into organizations (type, name, territory_id, status) values ('SELLER','Course',$1,'under_review') returning id",
        [w.t1],
      )
    ).rows[0].id as string;
    const targets = ["validated", "rejected"];
    const res = await Promise.all(
      Array.from({ length: 16 }, (_, i) =>
        tx(
          pool[i]!,
          i % 2 ? w.u.admin : w.u.managerT1,
          "select public.set_organization_status($1, $2, 'course')",
          [org, targets[i % 2]],
        ),
      ),
    );
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    const status = (await db.admin.query("select status from organizations where id = $1", [org]))
      .rows[0].status;
    const audits = (
      await db.admin.query(
        "select details from audit_events where target_id = $1 and action like 'organization.%' order by id",
        [org],
      )
    ).rows;
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0].details)).toContain(status);
  });
});

describe("intégrité en cas d'échec ou d'interruption", () => {
  it("un échec en milieu de transaction n'écrit ni rôle ni audit (atomicité)", async () => {
    const target = await mkUser(db, "atomique");
    const c = pool[0]!;
    await c.query("begin");
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: w.u.admin, role: "authenticated", aal: "aal2" }),
    ]);
    await c.query("select public.grant_role($1, 'COMMERCIAL', 'territory', $2, 'test')", [
      target,
      w.t1,
    ]);
    await expect(c.query("select 1/0")).rejects.toThrow();
    await c.query("rollback");
    expect(
      await count(
        "select count(*) n from role_assignments where user_id = $1 and role = 'COMMERCIAL'",
        [target],
      ),
    ).toBe(0);
    expect(
      await count(
        "select count(*) n from audit_events where action = 'role.granted' and details->>'user' = $1",
        [target],
      ),
    ).toBe(0);
  });

  it("connexion interrompue (processus tué) avant commit : aucune écriture partielle", async () => {
    const target = await mkUser(db, "interrompu");
    const victim = await extraClient(db);
    const pid = (await victim.query("select pg_backend_pid() pid")).rows[0].pid as number;
    await victim.query("begin");
    await victim.query("set local role authenticated");
    await victim.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: w.u.admin, role: "authenticated", aal: "aal2" }),
    ]);
    await victim.query("select public.grant_role($1, 'COMMERCIAL', 'territory', $2, 'test')", [
      target,
      w.t1,
    ]);
    victim.on("error", () => undefined);
    await db.admin.query("select pg_terminate_backend($1)", [pid]);
    await new Promise((r) => setTimeout(r, 300));
    expect(
      await count(
        "select count(*) n from role_assignments where user_id = $1 and role = 'COMMERCIAL'",
        [target],
      ),
    ).toBe(0);
    expect(
      await count(
        "select count(*) n from audit_events where action = 'role.granted' and details->>'user' = $1",
        [target],
      ),
    ).toBe(0);
  });

  it("l'audit ne peut être ni modifié ni supprimé par un utilisateur applicatif", async () => {
    for (const sql of [
      "update audit_events set reason = 'x'",
      "delete from audit_events",
      "truncate audit_events",
    ]) {
      const r = await tx(pool[1]!, w.u.admin, sql);
      expect(r.ok, sql).toBe(false);
    }
  });
});

describe("isolation entre organisations (balayage exhaustif)", () => {
  const orgs = () => [w.orgA, w.orgB, w.orgC, w.orgX, w.orgY];
  const seesOrg = async (user: string, org: string) =>
    (
      (await tx(pool[2]!, user, "select id from organizations where id = $1", [org])) as {
        rows: unknown[];
      }
    ).rows.length > 0;
  const seesStore = async (user: string, store: string) =>
    (
      (await tx(pool[2]!, user, "select id from stores where id = $1", [store])) as {
        rows: unknown[];
      }
    ).rows.length > 0;

  it("vendeurs et acheteurs pro ne voient que leur organisation", async () => {
    const own: [string, string][] = [
      [w.u.sellerA, w.orgA],
      [w.u.sellerB, w.orgB],
      [w.u.sellerC, w.orgC],
      [w.u.bizX, w.orgX],
      [w.u.bizY, w.orgY],
    ];
    for (const [user, mine] of own)
      for (const org of orgs())
        expect(await seesOrg(user, org), `${user.slice(0, 4)} → ${org.slice(0, 4)}`).toBe(
          org === mine,
        );
  });

  it("brouillons de boutiques : visibles du seul propriétaire (et du périmètre habilité), jamais d'un autre vendeur", async () => {
    expect(await seesStore(w.u.sellerA, w.s.a2)).toBe(true);
    expect(await seesStore(w.u.sellerB, w.s.a2)).toBe(false);
    expect(await seesStore(w.u.sellerA, w.s.b2)).toBe(false);
    expect(await seesStore(w.u.buyer1, w.s.a2)).toBe(false);
    expect(await seesStore(w.u.buyer1, w.s.a1)).toBe(true); // catalogue public actif
  });

  it("un commercial ne voit que les organisations qui lui sont affectées", async () => {
    expect(await seesOrg(w.u.commercialT1, w.orgA)).toBe(true);
    expect(await seesOrg(w.u.commercialT1, w.orgB)).toBe(false);
    expect(await seesOrg(w.u.commercialT1, w.orgX)).toBe(false); // même territoire, non affecté
    expect(await seesOrg(w.u.commercialT2, w.orgA)).toBe(false);
  });

  it("aucune écriture inter-organisations (boutique d'autrui) même avec un identifiant connu", async () => {
    const r = await tx(
      pool[3]!,
      w.u.sellerB,
      "update stores set name = 'piraté' where id = $1 returning id",
      [w.s.a1],
    );
    expect(r.ok && r.rows.length).toBe(0);
    const ins = await tx(
      pool[3]!,
      w.u.sellerB,
      "insert into stores (organization_id, name, status) values ($1,'intrus','draft')",
      [w.orgA],
    );
    expect(ins.ok).toBe(false);
  });
});

describe("absence d'escalade indirecte de privilèges", () => {
  it("aucun rôle non-ADMIN ne peut s'attribuer, attribuer ou retirer des rôles", async () => {
    const actors = [w.u.buyer1, w.u.bizX, w.u.sellerA, w.u.commercialT1, w.u.managerT1];
    for (const a of actors) {
      const g = await tx(pool[4]!, a, "select public.grant_role($1,'ADMIN','global',null,'x')", [
        a,
      ]);
      expect(g.ok, "auto-attribution ADMIN").toBe(false);
      const g2 = await tx(
        pool[4]!,
        a,
        "select public.grant_role($1,'MANAGER','territory',$2,'x')",
        [w.u.buyer2, w.t1],
      );
      expect(g2.ok, "attribution à autrui").toBe(false);
      const d = await tx(
        pool[4]!,
        a,
        "insert into role_assignments (user_id, role, scope_type) values ($1,'ADMIN','global')",
        [a],
      );
      expect(d.ok, "insertion directe").toBe(false);
      const u = await tx(
        pool[4]!,
        a,
        "update role_assignments set role = 'ADMIN' where user_id = $1 returning id",
        [a],
      );
      expect(u.ok && u.rows.length, "mise à jour directe").toBeFalsy();
    }
  });

  it("un utilisateur ne peut pas s'auto-affecter à une organisation ni s'y inscrire de force", async () => {
    const m = await tx(
      pool[5]!,
      w.u.buyer1,
      "insert into memberships (user_id, organization_id, status) values ($1,$2,'active')",
      [w.u.buyer1, w.orgA],
    );
    expect(m.ok).toBe(false);
    const a = await tx(pool[5]!, w.u.commercialT1, "select public.assign_organization($1,$2,'x')", [
      w.orgX,
      w.u.commercialT1,
    ]);
    expect(a.ok).toBe(false);
  });

  it("un compte désactivé perd immédiatement ses droits (même jeton)", async () => {
    const user = await mkUser(db, "ephemere");
    await mkMember(db, user, w.orgA);
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'SELLER','organization',$2)",
      [user, w.orgA],
    );
    const before = await tx(pool[6]!, user, "select id from organizations where id = $1", [w.orgA]);
    expect(before.ok && before.rows.length).toBe(1);
    await db.admin.query("update profiles set disabled_at = now() where id = $1", [user]);
    const after = await tx(pool[6]!, user, "select id from organizations where id = $1", [w.orgA]);
    expect(after.ok && after.rows.length).toBe(0);
  });
});

describe("charge raisonnable (environnement isolé, base locale)", () => {
  it("2 000 lectures RLS réparties sur 20 connexions : aucune erreur, p95 sous 1,5 s", async () => {
    const users = [
      w.u.buyer1,
      w.u.sellerA,
      w.u.sellerB,
      w.u.bizX,
      w.u.commercialT1,
      w.u.managerT2,
      w.u.admin,
    ];
    const latencies: number[] = [];
    const errors: string[] = [];
    const t0 = Date.now();
    await Promise.all(
      pool.map(async (c, ci) => {
        for (let i = 0; i < 100; i++) {
          const t = performance.now();
          const r = await tx(
            c,
            users[(ci + i) % users.length]!,
            "select count(*) from stores s join organizations o on o.id = s.organization_id",
          );
          latencies.push(performance.now() - t);
          if (!r.ok) errors.push(r.message);
        }
      }),
    );
    latencies.sort((a, b) => a - b);
    const p = (q: number) => latencies[Math.floor(latencies.length * q)]!;
    // eslint-disable-next-line no-console
    console.log(
      `CHARGE lectures=${latencies.length} durée=${Date.now() - t0}ms p50=${p(0.5).toFixed(1)}ms p95=${p(0.95).toFixed(1)}ms max=${latencies.at(-1)!.toFixed(1)}ms`,
    );
    expect(errors).toEqual([]);
    expect(p(0.95)).toBeLessThan(1500);
  });
});
