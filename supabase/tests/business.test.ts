import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, mkMember, mkOrg, mkUser, type Db } from "./helpers";
import { buildWorld, type World } from "./fixtures";
import { createDb } from "./helpers";

/** Mentouji Business (acheteurs professionnels B2B) : cohérence rôle/organisation, isolation, parcours dossier. */
let db: Db;
let w: World;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

describe("Business : compatibilité rôle / type d'organisation", () => {
  it("BUSINESS_BUYER refusé sur une organisation vendeur, SELLER refusé sur une organisation Business", async () => {
    const u = await mkUser(db, "croise");
    await mkMember(db, u, w.orgA);
    await mkMember(db, u, w.orgX);
    const e1 = await errorOf(
      as(
        db,
        w.u.admin,
        (q) => q("select grant_role($1,'BUSINESS_BUYER','organization',$2,'test')", [u, w.orgA]),
        { aal: "aal2" },
      ),
    );
    const e2 = await errorOf(
      as(
        db,
        w.u.admin,
        (q) => q("select grant_role($1,'SELLER','organization',$2,'test')", [u, w.orgX]),
        { aal: "aal2" },
      ),
    );
    expect(e1).toMatch(/incompatible/);
    expect(e2).toMatch(/incompatible/);
  });
  it("BUSINESS_BUYER exige une portée organisation (pas globale ni territoire)", async () => {
    const u = await mkUser(db, "portee");
    expect(
      await denied(
        as(
          db,
          w.u.admin,
          (q) => q("select grant_role($1,'BUSINESS_BUYER','global',null,'t')", [u]),
          { aal: "aal2" },
        ),
      ),
    ).toBe(true);
  });
});

describe("Business : isolation et séparation des univers", () => {
  it("un acheteur particulier ne voit aucune organisation Business", async () => {
    const rows = await as(db, w.u.buyer1, (q) => q("select id from organizations"));
    expect(rows).toHaveLength(0);
  });
  it("une organisation Business ne voit que la sienne (pas les autres Business ni les vendeurs)", async () => {
    const rows = await as(db, w.u.bizX, (q) => q<{ id: string }>("select id from organizations"));
    expect(rows.map((r) => r.id)).toEqual([w.orgX]);
  });
  it("un acheteur Business ne gère aucune boutique et ne crée pas de rôle", async () => {
    expect(
      await denied(
        as(db, w.u.bizX, (q) =>
          q("insert into stores (organization_id, name, status) values ($1,'x','draft')", [w.orgX]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, w.u.bizX, (q) => q("select grant_role($1,'ADMIN','global',null,'x')", [w.u.bizX])),
      ),
    ).toBe(true);
  });
  it("un membre retiré perd immédiatement la visibilité de l'organisation Business", async () => {
    const member = await mkUser(db, "membre");
    await mkMember(db, member, w.orgX);
    expect(
      await as(db, member, (q) => q("select id from organizations where id = $1", [w.orgX])),
    ).toHaveLength(1);
    await as(db, w.u.bizX, (q) => q("select revoke_membership($1,$2,'départ')", [w.orgX, member]), {
      commit: true,
    });
    expect(
      await as(db, member, (q) => q("select id from organizations where id = $1", [w.orgX])),
    ).toHaveLength(0);
  });
  it("un acheteur Business d'une autre organisation ne peut pas retirer un membre", async () => {
    expect(
      await denied(
        as(db, w.u.bizY, (q) => q("select revoke_membership($1,$2,'x')", [w.orgX, w.u.bizX])),
      ),
    ).toBe(true);
  });
});

describe("Business : dossier professionnel (transitions et périmètre)", () => {
  it("soumission par l'organisation, instruction par le commercial affecté, validation par le manager avec motif", async () => {
    const org = await mkOrg(db, "BUSINESS", "Pro Z", w.t1, "draft");
    const owner = await mkUser(db, "ownerz");
    await mkMember(db, owner, org);
    await as(
      db,
      w.u.admin,
      (q) =>
        q("select grant_role($1,'BUSINESS_BUYER','organization',$2,'ouverture')", [owner, org]),
      { commit: true, aal: "aal2" },
    );
    await as(db, owner, (q) => q("select set_organization_status($1,'submitted',null)", [org]), {
      commit: true,
    });
    // commercial non affecté : refusé ; commercial affecté : accepté
    expect(
      await denied(
        as(
          db,
          w.u.commercialT1,
          (q) => q("select set_organization_status($1,'under_review',null)", [org]),
          { aal: "aal2" },
        ),
      ),
    ).toBe(true);
    await db.admin.query(
      "insert into dossier_assignments (organization_id, user_id) values ($1,$2)",
      [org, w.u.commercialT1],
    );
    await as(
      db,
      w.u.commercialT1,
      (q) => q("select set_organization_status($1,'under_review',null)", [org]),
      { commit: true, aal: "aal2" },
    );
    // le commercial ne valide pas ; le manager exige un motif
    expect(
      await denied(
        as(
          db,
          w.u.commercialT1,
          (q) => q("select set_organization_status($1,'validated','ok')", [org]),
          { aal: "aal2" },
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(
          db,
          w.u.managerT1,
          (q) => q("select set_organization_status($1,'validated','')", [org]),
          { aal: "aal2" },
        ),
      ),
    ).toBe(true);
    await as(
      db,
      w.u.managerT1,
      (q) => q("select set_organization_status($1,'validated','pièces conformes')", [org]),
      { commit: true, aal: "aal2" },
    );
    const st = (await db.admin.query("select status from organizations where id=$1", [org])).rows[0]
      .status;
    expect(st).toBe("validated");
    // l'acheteur Business ne peut pas se valider lui-même
    expect(
      await denied(
        as(db, owner, (q) => q("select set_organization_status($1,'validated','moi')", [org]), {
          aal: "aal2",
        }),
      ),
    ).toBe(true);
  });
  it("un manager d'un autre territoire ne valide pas un dossier Business hors périmètre", async () => {
    expect(
      await denied(
        as(
          db,
          w.u.managerT2,
          (q) => q("select set_organization_status($1,'validated','x')", [w.orgX]),
          { aal: "aal2" },
        ),
      ),
    ).toBe(true);
  });
});
