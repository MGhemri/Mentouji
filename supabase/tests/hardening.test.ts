import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Db,
  as,
  createDb,
  denied,
  errorOf,
  extraClient,
  mkAssignment,
  mkUser,
} from "./helpers";
import { type World, buildWorld } from "./fixtures";

let db: Db;
let w: World;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => {
  await db.drop();
});

const setStatus = (
  user: string,
  org: string,
  status: string,
  reason = "motif de test",
  commit = true,
) =>
  as(
    db,
    user,
    (q) => q("select set_organization_status($1, $2::dossier_status, $3)", [org, status, reason]),
    { commit },
  );
const orgStatus = async (org: string) =>
  (await db.admin.query("select status from organizations where id = $1", [org])).rows[0]
    .status as string;

describe("statut d'organisation : visibilité et droits opérationnels", () => {
  it("une organisation suspendue disparaît du catalogue public et ne peut plus gérer ses boutiques; la réactivation rétablit", async () => {
    expect(
      (await as(db, null, (q) => q("select id from stores where id = $1", [w.s.a1]))).length,
    ).toBe(1);
    await setStatus(w.u.managerT1, w.orgA, "suspended");
    expect(await orgStatus(w.orgA)).toBe("suspended");
    // visiteur et acheteur : boutique A1 (statut active) n'est plus visible
    expect(
      await as(db, null, (q) => q("select id from stores where id = $1", [w.s.a1])),
    ).toHaveLength(0);
    expect(
      await as(db, w.u.buyer1, (q) => q("select id from stores where id = $1", [w.s.a1])),
    ).toHaveLength(0);
    // le vendeur suspendu ne peut ni créer ni modifier de boutique
    expect(
      await denied(
        as(db, w.u.sellerA, (q) =>
          q("insert into stores (organization_id, name) values ($1, 'x')", [w.orgA]),
        ),
      ),
    ).toBe(true);
    expect(
      await as(db, w.u.sellerA, (q) =>
        q("update stores set name = 'x' where id = $1 returning id", [w.s.a2]),
      ),
    ).toHaveLength(0);
    // la modération peut toujours intervenir (archiver une boutique d'une organisation suspendue)
    expect(
      await as(db, w.u.admin, (q) =>
        q("update stores set status = 'archived' where id = $1 returning id", [w.s.a2]),
      ),
    ).toHaveLength(1);
    // réactivation
    await setStatus(w.u.managerT1, w.orgA, "validated");
    expect(
      await as(db, null, (q) => q("select id from stores where id = $1", [w.s.a1])),
    ).toHaveLength(1);
    expect(
      await as(db, w.u.sellerA, (q) =>
        q("update stores set name = 'Renommée' where id = $1 returning id", [w.s.a1]),
      ),
    ).toHaveLength(1);
  });
  it("une organisation refusée ne publie rien", async () => {
    const t = await db.admin.query("select territory_id from organizations where id = $1", [
      w.orgC,
    ]);
    expect(t.rows).toHaveLength(1);
    await db.admin.query("update organizations set status = 'rejected' where id = $1", [w.orgC]);
    expect(
      await as(db, w.u.sellerC, (q) =>
        q("update stores set name = 'x' where id = $1 returning id", [w.s.c1]),
      ),
    ).toHaveLength(0);
    await db.admin.query("update organizations set status = 'submitted' where id = $1", [w.orgC]);
  });
});

describe("transitions de dossier explicites", () => {
  it("la table de transitions refuse toutes les transitions non déclarées", async () => {
    const allowed = new Set(
      (
        await db.admin.query("select from_status || '>' || to_status as t from dossier_transitions")
      ).rows.map((r) => r.t as string),
    );
    const statuses = ["draft", "submitted", "under_review", "validated", "rejected", "suspended"];
    const org = (
      await db.admin.query(
        "insert into organizations (type, name, territory_id) values ('SELLER','Transitions',$1) returning id",
        [w.t1],
      )
    ).rows[0].id as string;
    for (const from of statuses) {
      for (const to of statuses) {
        if (from === to || allowed.has(`${from}>${to}`)) continue;
        await db.admin.query("update organizations set status = $2 where id = $1", [org, from]);
        expect(await errorOf(setStatus(w.u.admin, org, to, "x", false)), `${from}>${to}`).toMatch(
          /Transition interdite/,
        );
      }
    }
  });
  it("chaque transition autorisée exige sa permission (ni vendeur, ni commercial ne valident)", async () => {
    const org = (
      await db.admin.query(
        "insert into organizations (type, name, territory_id, status) values ('SELLER','Flux',$1,'under_review') returning id",
        [w.t1],
      )
    ).rows[0].id as string;
    await mkAssignment(db, org, w.u.commercialT1);
    expect(await denied(setStatus(w.u.commercialT1, org, "validated", "x", false))).toBe(true);
    expect(await denied(setStatus(w.u.sellerA, org, "validated", "x", false))).toBe(true);
    expect(await denied(setStatus(w.u.buyer1, org, "validated", "x", false))).toBe(true);
    expect(await denied(setStatus(w.u.managerT2, org, "validated", "x", false))).toBe(true); // autre territoire
    await setStatus(w.u.managerT1, org, "validated");
    expect(await orgStatus(org)).toBe("validated");
  });
  it("le statut d'organisation ne peut pas être modifié par un UPDATE direct, même pour un admin", async () => {
    expect(
      await denied(
        as(db, w.u.admin, (q) =>
          q("update organizations set status = 'validated' where id = $1", [w.orgC]),
        ),
      ),
    ).toBe(true);
  });
  it("deux validations concurrentes : une seule réussit (verrou de ligne)", async () => {
    const org = (
      await db.admin.query(
        "insert into organizations (type, name, territory_id, status) values ('SELLER','Concurrence',$1,'under_review') returning id",
        [w.t1],
      )
    ).rows[0].id as string;
    const c1 = db.admin;
    const c2 = await extraClient(db);
    try {
      const start = async (c: typeof c1, user: string) => {
        await c.query("begin");
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: user, role: "authenticated", aal: "aal2" }),
        ]);
      };
      await start(c1, w.u.managerT1);
      await c1.query("select set_organization_status($1, 'validated', 'premier')", [org]);
      await start(c2, w.u.admin);
      const second = c2
        .query("select set_organization_status($1, 'rejected', 'second')", [org])
        .then(
          () => "ok",
          (e: Error) => e.message,
        );
      await new Promise((r) => setTimeout(r, 200)); // le second attend le verrou
      await c1.query("commit");
      expect(await second).toMatch(/Transition interdite/);
      await c2.query("rollback");
      expect(await orgStatus(org)).toBe("validated");
    } finally {
      await c2.end();
    }
  });
});

describe("affectation explicite des commerciaux", () => {
  it("défaut restrictif : un commercial sans affectation ne voit rien, même dans son territoire", async () => {
    const fresh = await mkUser(db, "comm-sans-affectation");
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'COMMERCIAL','territory',$2)",
      [fresh, w.t1],
    );
    expect(await as(db, fresh, (q) => q("select id from organizations"))).toHaveLength(0);
    expect(
      await as(db, fresh, (q) => q("select id from stores where status <> 'active'")),
    ).toHaveLength(0);
  });
  it("un commercial même global n'accède qu'aux dossiers affectés", async () => {
    const g = await mkUser(db, "comm-global");
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type) values ($1,'COMMERCIAL','global')",
      [g],
    );
    expect(await as(db, g, (q) => q("select id from organizations"))).toHaveLength(0);
  });
  it("le manager affecte dans son territoire, avec motif; pas un commercial d'un autre territoire; pas hors territoire", async () => {
    const x = w.orgX;
    expect(
      await denied(
        as(db, w.u.commercialT1, (q) =>
          q("select assign_organization($1, $2, 'x')", [x, w.u.commercialT1]),
        ),
      ),
    ).toBe(true); // pas d'auto-affectation
    expect(
      await denied(
        as(db, w.u.managerT1, (q) =>
          q("select assign_organization($1, $2, '')", [x, w.u.commercialT1]),
        ),
      ),
    ).toBe(true);
    expect(
      await errorOf(
        as(db, w.u.managerT1, (q) =>
          q("select assign_organization($1, $2, 'x')", [x, w.u.commercialT2]),
        ),
      ),
    ).toMatch(/pas un commercial de ce territoire/);
    expect(
      await denied(
        as(db, w.u.managerT2, (q) =>
          q("select assign_organization($1, $2, 'x')", [x, w.u.commercialT2]),
        ),
      ),
    ).toBe(true); // dossier hors territoire du manager
    await as(
      db,
      w.u.managerT1,
      (q) =>
        q("select assign_organization($1, $2, 'répartition du portefeuille')", [
          x,
          w.u.commercialT1,
        ]),
      { commit: true },
    );
    expect(
      await as(db, w.u.commercialT1, (q) => q("select id from organizations where id = $1", [x])),
    ).toHaveLength(1);
    await as(
      db,
      w.u.managerT1,
      (q) => q("select unassign_organization($1, $2, 'réaffectation')", [x, w.u.commercialT1]),
      { commit: true },
    );
    expect(
      await as(db, w.u.commercialT1, (q) => q("select id from organizations where id = $1", [x])),
    ).toHaveLength(0);
    const audit = await db.admin.query(
      "select action from audit_events where scope_id = $1 and action like 'dossier.%' order by id",
      [x],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(["dossier.assigned", "dossier.unassigned"]);
  });
});

describe("motifs obligatoires sur les retraits", () => {
  it("revoke_role et revoke_membership refusent un motif vide ou blanc", async () => {
    const u = await mkUser(db, "motif");
    const ra = (
      await db.admin.query(
        "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'COMMERCIAL','territory',$2) returning id",
        [u, w.t1],
      )
    ).rows[0].id as string;
    expect(await errorOf(as(db, w.u.admin, (q) => q("select revoke_role($1, '')", [ra])))).toMatch(
      /Motif/,
    );
    expect(
      await errorOf(as(db, w.u.admin, (q) => q("select revoke_role($1, '   ')", [ra]))),
    ).toMatch(/Motif/);
    expect(
      await errorOf(
        as(db, w.u.sellerA, (q) =>
          q("select revoke_membership($1, $2, '')", [w.orgA, w.u.sellerA]),
        ),
      ),
    ).toMatch(/Motif/);
    expect(
      (await db.admin.query("select revoked_at from role_assignments where id = $1", [ra])).rows[0]
        .revoked_at,
    ).toBeNull();
  });
});

describe("bootstrap du premier administrateur et escalade indirecte", () => {
  it("bootstrap_first_admin n'est appelable ni par un utilisateur ni par un visiteur", async () => {
    expect(
      await denied(
        as(db, w.u.admin, (q) => q("select iam.bootstrap_first_admin($1)", [w.u.buyer1])),
      ),
    ).toBe(true);
    expect(
      await denied(as(db, null, (q) => q("select iam.bootstrap_first_admin($1)", [w.u.buyer1]))),
    ).toBe(true);
  });
  it("sur une base sans admin : une seule exécution, auditée; ensuite refusée", async () => {
    const b = await createDb();
    try {
      const first = await mkUser(b, "premier");
      const second = await mkUser(b, "second");
      await b.admin.query("select iam.bootstrap_first_admin($1)", [first]);
      const roles = (
        await b.admin.query(
          "select role from role_assignments where user_id = $1 and revoked_at is null order by 1",
          [first],
        )
      ).rows.map((r) => r.role);
      expect([...roles].sort()).toEqual(["ADMIN", "BUYER"]);
      expect(
        (
          await b.admin.query(
            "select count(*)::int c from audit_events where action = 'role.bootstrap_admin'",
          )
        ).rows[0].c,
      ).toBe(1);
      expect(
        await errorOf(b.admin.query("select iam.bootstrap_first_admin($1)", [second])),
      ).toMatch(/existe déjà/);
    } finally {
      await b.drop();
    }
  });
  it("aucune voie d'escalade indirecte pour un vendeur, un commercial ou un manager", async () => {
    for (const actor of [w.u.sellerA, w.u.commercialT1, w.u.managerT1, w.u.buyer1]) {
      const attempts = [
        "insert into memberships (user_id, organization_id, status) values (auth.uid(), '" +
          w.orgB +
          "', 'active')",
        "insert into organizations (type, name) values ('SELLER', 'fantôme')",
        "insert into dossier_assignments (organization_id, user_id) values ('" +
          w.orgB +
          "', auth.uid())",
        "update role_permissions set permission = 'role.assign'",
        "insert into role_permissions (role, permission) values ('BUYER', 'role.assign')",
        "update dossier_transitions set permission = 'org.read'",
        "update iam_settings set bool_value = false",
        "update profiles set id = id where id <> auth.uid()",
      ];
      for (const sql of attempts) {
        const res = await as(db, actor, async (q) => {
          try {
            return (await q(sql)).length;
          } catch {
            return "refusé";
          }
        });
        expect(res === "refusé" || res === 0, `${actor}: ${sql}`).toBe(true);
      }
    }
  });
  it("limite connue et documentée : un admin peut attribuer ADMIN à un autre compte (audité, motif obligatoire)", async () => {
    const target = await mkUser(db, "futur-admin");
    const id = await as(
      db,
      w.u.admin,
      async (q) =>
        (
          await q<{ grant_role: string }>(
            "select grant_role($1, 'ADMIN', 'global', null, 'double contrôle humain requis (fictif)')",
            [target],
          )
        )[0]!.grant_role,
      { commit: true },
    );
    expect(
      (await db.admin.query("select reason from audit_events where target_id = $1", [id])).rows,
    ).toHaveLength(1);
  });
});
