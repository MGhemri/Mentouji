import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Db, as, createDb, denied, errorOf, mkAssignment, mkUser } from "./helpers";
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

const names = (rows: { name: string }[]) => rows.map((r) => r.name).sort();

describe("inscription publique", () => {
  it("crée un profil et uniquement le rôle BUYER, même si des métadonnées demandent ADMIN", async () => {
    const id = await mkUser(db, "pirate", {
      role: "ADMIN",
      roles: ["ADMIN"],
      display_name: "Pirate",
    });
    const rows = (
      await db.admin.query("select role, scope_type from role_assignments where user_id = $1", [id])
    ).rows;
    expect(rows).toEqual([{ role: "BUYER", scope_type: "global" }]);
  });
});

describe("visiteur anonyme (default deny)", () => {
  it("ne voit que les boutiques actives", async () => {
    const rows = await as(db, null, (q) => q<{ name: string }>("select name from stores"));
    expect(names(rows)).toEqual(["Boutique A1 active", "Boutique B1 active"]);
  });
  it("n'accède ni aux organisations, ni aux profils, ni aux rôles, ni à l'audit", async () => {
    for (const t of [
      "organizations",
      "profiles",
      "role_assignments",
      "audit_events",
      "memberships",
      "iam_settings",
    ])
      expect(await denied(as(db, null, (q) => q(`select * from ${t}`))), t).toBe(true);
  });
  it("ne peut rien écrire", async () => {
    expect(
      await denied(
        as(db, null, (q) =>
          q("insert into stores (organization_id, name) values ($1, 'x')", [w.orgA]),
        ),
      ),
    ).toBe(true);
  });
  it("ne peut pas appeler les RPC sensibles", async () => {
    expect(
      await denied(
        as(db, null, (q) => q("select grant_role($1, 'ADMIN', 'global', null, 'x')", [w.u.buyer1])),
      ),
    ).toBe(true);
  });
});

describe("BUYER", () => {
  it("ne voit que les boutiques publiées, pas les brouillons, ni les organisations d'autrui", async () => {
    const stores = await as(db, w.u.buyer1, (q) => q<{ name: string }>("select name from stores"));
    expect(names(stores)).toEqual(["Boutique A1 active", "Boutique B1 active"]);
    expect(await as(db, w.u.buyer1, (q) => q("select id from organizations"))).toHaveLength(0);
  });
  it("ne voit que son propre profil et ses propres rôles", async () => {
    expect(await as(db, w.u.buyer1, (q) => q("select id from profiles"))).toEqual([
      { id: w.u.buyer1 },
    ]);
    const roles = await as(db, w.u.buyer1, (q) =>
      q<{ user_id: string }>("select user_id from role_assignments"),
    );
    expect(roles.every((r) => r.user_id === w.u.buyer1)).toBe(true);
  });
  it("ne peut ni créer de boutique, ni s'attribuer un rôle, ni appeler grant_role", async () => {
    expect(
      await denied(
        as(db, w.u.buyer1, (q) =>
          q("insert into stores (organization_id, name) values ($1, 'x')", [w.orgA]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.buyer1, (q) =>
          q("insert into role_assignments (user_id, role) values ($1, 'ADMIN')", [w.u.buyer1]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.buyer1, (q) =>
          q("select grant_role($1, 'ADMIN', 'global', null, 'x')", [w.u.buyer1]),
        ),
      ),
    ).toBe(true);
  });
  it("ne peut pas modifier le profil d'un autre, ni son propre champ disabled_at", async () => {
    const other = await as(db, w.u.buyer1, (q) =>
      q("update profiles set display_name = 'hack' where id = $1 returning id", [w.u.buyer2]),
    );
    expect(other).toHaveLength(0);
    expect(
      await denied(
        as(db, w.u.buyer1, (q) =>
          q("update profiles set disabled_at = null where id = $1", [w.u.buyer1]),
        ),
      ),
    ).toBe(true);
  });
});

describe("accès croisés entre organisations (T01)", () => {
  it("un vendeur voit ses boutiques (brouillons inclus) mais pas celles d'un autre vendeur", async () => {
    const rows = await as(db, w.u.sellerA, (q) => q<{ name: string }>("select name from stores"));
    expect(names(rows)).toEqual([
      "Boutique A1 active",
      "Boutique A2 brouillon",
      "Boutique B1 active",
    ]);
  });
  it("un vendeur ne peut pas modifier la boutique d'un autre vendeur", async () => {
    const rows = await as(db, w.u.sellerA, (q) =>
      q("update stores set name = 'piraté' where id = $1 returning id", [w.s.b1]),
    );
    expect(rows).toHaveLength(0);
    expect(
      await denied(
        as(db, w.u.sellerA, (q) =>
          q("insert into stores (organization_id, name) values ($1, 'x')", [w.orgB]),
        ),
      ),
    ).toBe(true);
  });
  it("un vendeur modifie sa propre boutique mais ne la déplace pas vers une autre organisation", async () => {
    const rows = await as(db, w.u.sellerA, (q) =>
      q("update stores set name = 'Renommée' where id = $1 returning id", [w.s.a2]),
    );
    expect(rows).toHaveLength(1);
    expect(
      await denied(
        as(db, w.u.sellerA, (q) =>
          q("update stores set organization_id = $2 where id = $1", [w.s.a2, w.orgB]),
        ),
      ),
    ).toBe(true);
  });
  it("un vendeur ne lit pas les organisations ni les appartenances d'un autre", async () => {
    const orgs = await as(db, w.u.sellerA, (q) =>
      q<{ id: string }>("select id from organizations"),
    );
    expect(orgs.map((o) => o.id)).toEqual([w.orgA]);
    const members = await as(db, w.u.sellerA, (q) =>
      q<{ organization_id: string }>("select organization_id from memberships"),
    );
    expect(members.every((m) => m.organization_id === w.orgA)).toBe(true);
  });
  it("un acheteur professionnel ne voit que son organisation", async () => {
    const orgs = await as(db, w.u.bizX, (q) => q<{ id: string }>("select id from organizations"));
    expect(orgs.map((o) => o.id)).toEqual([w.orgX]);
  });
});

describe("T02 : vendeur non validé ne publie pas", () => {
  it("le vendeur ne peut pas passer sa boutique en active", async () => {
    expect(
      await denied(
        as(db, w.u.sellerA, (q) =>
          q("update stores set status = 'active' where id = $1", [w.s.a2]),
        ),
      ),
    ).toBe(true);
  });
  it("même l'admin ne peut pas publier la boutique d'une organisation non validée", async () => {
    expect(
      await errorOf(
        as(db, w.u.admin, (q) => q("update stores set status = 'active' where id = $1", [w.s.c1])),
      ),
    ).toMatch(/non validée/);
  });
  it("l'admin publie la boutique d'une organisation validée et l'événement est audité", async () => {
    await as(
      db,
      w.u.admin,
      (q) => q("update stores set status = 'active' where id = $1", [w.s.a2]),
      { commit: true },
    );
    const audit = await db.admin.query("select action from audit_events where target_id = $1", [
      w.s.a2,
    ]);
    expect(audit.rows.map((r) => r.action)).toContain("store.status_changed");
    await db.admin.query("begin");
    await db.admin.query("set local session_replication_role = replica"); // remise à l'état initial de la fixture
    await db.admin.query("update stores set status = 'draft' where id = $1", [w.s.a2]);
    await db.admin.query("commit");
  });
  it("un vendeur crée une boutique brouillon et la relit dans la même requête (INSERT ... RETURNING)", async () => {
    const rows = await as(db, w.u.sellerA, (q) =>
      q(
        "insert into stores (organization_id, name) values ($1, 'Nouvelle boutique') returning id, status",
        [w.orgA],
      ),
    );
    expect(rows).toHaveLength(1);
    expect((rows[0] as { status: string }).status).toBe("draft");
  });
  it("un vendeur ne peut pas créer une boutique directement active", async () => {
    expect(
      await denied(
        as(db, w.u.sellerA, (q) =>
          q("insert into stores (organization_id, name, status) values ($1, 'x', 'active')", [
            w.orgA,
          ]),
        ),
      ),
    ).toBe(true);
  });
});

describe("T10 : périmètre territorial", () => {
  it("le commercial T1 ne voit que ses dossiers affectés (pas tout le territoire), jamais ceux de T2", async () => {
    const orgs = await as(db, w.u.commercialT1, (q) =>
      q<{ id: string }>("select id from organizations"),
    );
    expect(orgs.map((o) => o.id).sort()).toEqual([w.orgA, w.orgC].sort()); // orgX (T1) non affecté : invisible
    const stores = await as(db, w.u.commercialT1, (q) =>
      q<{ id: string }>("select id from stores where status <> 'active' or true"),
    );
    expect(stores.map((s) => s.id)).toContain(w.s.c1);
    expect(stores.map((s) => s.id)).not.toContain(w.s.b2);
  });
  it("le commercial T1 prépare un dossier T1 mais pas un dossier T2, et ne valide jamais", async () => {
    await as(db, w.u.commercialT1, (q) =>
      q("select set_organization_status($1, 'under_review', 'prise en charge')", [w.orgC]),
    );
    expect(
      await denied(
        as(db, w.u.commercialT1, (q) =>
          q("select set_organization_status($1, 'under_review', 'x')", [w.orgB]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.commercialT1, (q) =>
          q("select set_organization_status($1, 'validated', 'x')", [w.orgC]),
        ),
      ),
    ).toBe(true);
  });
  it("le commercial ne modifie ni boutique ni attribution de rôle, et n'a aucun droit financier implicite", async () => {
    expect(
      await as(db, w.u.commercialT1, (q) =>
        q("update stores set name = 'x' where id = $1 returning id", [w.s.c1]),
      ),
    ).toHaveLength(0);
    expect(
      await denied(
        as(db, w.u.commercialT1, (q) =>
          q("select grant_role($1, 'ADMIN', 'global', null, 'x')", [w.u.commercialT1]),
        ),
      ),
    ).toBe(true);
    const perms = (
      await db.admin.query("select permission from role_permissions where role = 'COMMERCIAL'")
    ).rows.map((r) => r.permission);
    expect(perms.some((p: string) => p.startsWith("finance"))).toBe(false);
  });
  it("le manager T1 valide un dossier T1 avec motif, pas un dossier T2, pas sans motif", async () => {
    expect(
      await denied(
        as(db, w.u.managerT1, (q) =>
          q("select set_organization_status($1, 'validated', 'x')", [w.orgB]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.managerT1, (q) =>
          q("select set_organization_status($1, 'validated', '')", [w.orgC]),
        ),
      ),
    ).toBe(true);
    // Pas de contournement : « submitted » ne peut pas être validé sans examen.
    expect(
      await errorOf(
        as(db, w.u.managerT1, (q) =>
          q("select set_organization_status($1, 'validated', 'x')", [w.orgC]),
        ),
      ),
    ).toMatch(/Transition interdite/);
    await as(
      db,
      w.u.commercialT1,
      (q) => q("select set_organization_status($1, 'under_review', 'prise en charge')", [w.orgC]),
      { commit: true },
    );
    await as(
      db,
      w.u.managerT1,
      (q) =>
        q("select set_organization_status($1, 'validated', 'dossier conforme (fictif)')", [w.orgC]),
      { commit: true },
    );
    expect(
      (await db.admin.query("select status from organizations where id = $1", [w.orgC])).rows[0]
        .status,
    ).toBe("validated");
    await db.admin.query("update organizations set status = 'submitted' where id = $1", [w.orgC]);
  });
  it("le manager lit l'audit de son territoire seulement", async () => {
    await db.admin.query(
      `insert into audit_events (action, target_type, scope_type, scope_id) values
       ('test.t1','organization','organization',$1), ('test.t2','organization','organization',$2)`,
      [w.orgA, w.orgB],
    );
    const rows = await as(db, w.u.managerT1, (q) =>
      q<{ action: string }>("select action from audit_events where action like 'test.%'"),
    );
    expect(rows.map((r) => r.action)).toEqual(["test.t1"]);
  });
});

describe("attribution des rôles (admin)", () => {
  it("l'admin attribue un rôle avec motif; l'action est auditée", async () => {
    const target = await mkUser(db, "futur-commercial");
    const id = await as(
      db,
      w.u.admin,
      async (q) =>
        (
          await q<{ grant_role: string }>(
            "select grant_role($1, 'COMMERCIAL', 'territory', $2, 'recrutement fictif')",
            [target, w.t1],
          )
        )[0]!.grant_role,
      { commit: true },
    );
    expect(id).toBeTruthy();
    const audit = await db.admin.query(
      "select reason from audit_events where action = 'role.granted' and target_id = $1",
      [id],
    );
    expect(audit.rows[0].reason).toBe("recrutement fictif");
  });
  it("interdit l'auto-attribution, même pour un admin", async () => {
    expect(
      await errorOf(
        as(db, w.u.admin, (q) =>
          q("select grant_role($1, 'MANAGER', 'territory', $2, 'x')", [w.u.admin, w.t1]),
        ),
      ),
    ).toMatch(/Auto-attribution/);
  });
  it("exige un motif et refuse les combinaisons rôle/portée incohérentes", async () => {
    const target = await mkUser(db, "cible");
    expect(
      await errorOf(
        as(db, w.u.admin, (q) =>
          q("select grant_role($1, 'COMMERCIAL', 'territory', $2, '')", [target, w.t1]),
        ),
      ),
    ).toMatch(/Motif/);
    expect(
      await denied(
        as(db, w.u.admin, (q) =>
          q("select grant_role($1, 'ADMIN', 'organization', $2, 'x')", [target, w.orgA]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.admin, (q) =>
          q("select grant_role($1, 'SELLER', 'organization', $2, 'x')", [target, w.orgA]),
        ),
      ),
    ).toBe(true); // pas membre
    await db.admin.query(
      "insert into memberships (user_id, organization_id, status) values ($1, $2, 'active')",
      [target, w.orgX],
    );
    expect(
      await denied(
        as(db, w.u.admin, (q) =>
          q("select grant_role($1, 'SELLER', 'organization', $2, 'x')", [target, w.orgX]),
        ),
      ),
    ).toBe(true); // org de type BUSINESS
  });
  it("un manager ou un vendeur ne peut pas attribuer de rôle", async () => {
    for (const actor of [w.u.managerT1, w.u.sellerA, w.u.commercialT1]) {
      const target = await mkUser(db, "cible2");
      expect(
        await denied(
          as(db, actor, (q) =>
            q("select grant_role($1, 'COMMERCIAL', 'global', null, 'x')", [target]),
          ),
        ),
      ).toBe(true);
    }
  });
  it("aucune écriture directe sur role_assignments, même pour l'admin", async () => {
    expect(
      await denied(
        as(db, w.u.admin, (q) =>
          q("insert into role_assignments (user_id, role) values ($1, 'BUYER')", [w.u.buyer2]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(as(db, w.u.admin, (q) => q("update role_assignments set revoked_at = null"))),
    ).toBe(true);
  });
});

describe("T15 : retrait de droits effectif immédiatement", () => {
  it("révoquer le rôle coupe l'accès au prochain appel (même session)", async () => {
    const user = await mkUser(db, "comm-temp");
    await mkAssignment(db, w.orgA, user);
    const ra = (
      await db.admin.query(
        "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'COMMERCIAL','territory',$2) returning id",
        [user, w.t1],
      )
    ).rows[0].id;
    expect(await as(db, user, (q) => q("select id from organizations"))).not.toHaveLength(0);
    await as(db, w.u.admin, (q) => q("select revoke_role($1, 'départ')", [ra]), { commit: true });
    expect(await as(db, user, (q) => q("select id from organizations"))).toHaveLength(0);
  });
  it("révoquer l'appartenance retire le rôle vendeur sans toucher au rôle", async () => {
    const user = await mkUser(db, "seller-temp");
    await db.admin.query(
      "insert into memberships (user_id, organization_id, status) values ($1,$2,'active')",
      [user, w.orgA],
    );
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'SELLER','organization',$2)",
      [user, w.orgA],
    );
    expect(
      await as(db, user, (q) => q("select id from stores where status = 'draft'")),
    ).not.toHaveLength(0);
    await as(
      db,
      w.u.sellerA,
      (q) => q("select revoke_membership($1, $2, 'fin de collaboration')", [w.orgA, user]),
      { commit: true },
    );
    expect(
      await as(db, user, (q) => q("select id from stores where status = 'draft'")),
    ).toHaveLength(0);
  });
  it("un vendeur ne peut pas retirer un membre d'une autre organisation", async () => {
    expect(
      await denied(
        as(db, w.u.sellerA, (q) =>
          q("select revoke_membership($1, $2, 'x')", [w.orgB, w.u.sellerB]),
        ),
      ),
    ).toBe(true);
  });
  it("un compte désactivé perd tous ses droits", async () => {
    const user = await mkUser(db, "comm-disabled");
    await mkAssignment(db, w.orgA, user);
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'COMMERCIAL','territory',$2)",
      [user, w.t1],
    );
    expect(await as(db, user, (q) => q("select id from organizations"))).not.toHaveLength(0);
    await db.admin.query("update profiles set disabled_at = now() where id = $1", [user]);
    expect(await as(db, user, (q) => q("select id from organizations"))).toHaveLength(0);
  });
});

describe("audit append-only", () => {
  it("refuse update, delete et truncate par les triggers (un propriétaire de base peut les désactiver : voir ADR 0002)", async () => {
    await db.admin.query("insert into audit_events (action, target_type) values ('x', 'x')");
    expect(await denied(db.admin.query("update audit_events set action = 'y'"))).toBe(true);
    expect(await denied(db.admin.query("delete from audit_events"))).toBe(true);
    expect(await denied(db.admin.query("truncate audit_events"))).toBe(true);
  });
  it("les utilisateurs ne peuvent pas écrire dans le journal", async () => {
    expect(
      await denied(
        as(db, w.u.admin, (q) =>
          q("insert into audit_events (action, target_type) values ('forge','x')"),
        ),
      ),
    ).toBe(true);
  });
});
