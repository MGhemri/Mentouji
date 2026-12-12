import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Candidature d'organisation (vendeur / Business) : aucun privilège avant validation, rôle attribué à la validation. */
let db: Db;
let w: World;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
});
afterAll(async () => db.drop());

const apply = async (
  u: string,
  type: string,
  name = "Ma structure",
  territory: string | null = null,
) =>
  (
    await as(
      db,
      u,
      (q) => q<{ id: string }>("select organization_apply($1,$2,$3) id", [type, name, territory]),
      { commit: true },
    )
  )[0]!.id;
const roles = async (u: string) =>
  (
    await db.admin.query(
      "select role::text r, scope_id from role_assignments where user_id=$1 and revoked_at is null",
      [u],
    )
  ).rows;
const status =
  (org: string, to: string, reason = "ok") =>
  (u: string) =>
    as(db, u, (q) => q("select set_organization_status($1,$2,$3)", [org, to, reason]), {
      commit: true,
      aal: "aal2",
    });

describe("candidature d'organisation", () => {
  it("un acheteur peut candidater ; la candidature est en brouillon et il ne reçoit aucun privilège", async () => {
    const u = await mkUser(db, "cand1");
    const org = await apply(u, "SELLER", "Coopérative fictive", w.t1);
    const row = (
      await db.admin.query("select type::text, status::text from organizations where id=$1", [org])
    ).rows[0];
    expect(row).toEqual({ type: "SELLER", status: "draft" });
    expect((await roles(u)).map((r) => r.r)).toEqual(["BUYER"]);
    expect(
      await denied(
        as(db, u, (q) =>
          q("insert into stores (organization_id, name, status) values ($1,'x','draft')", [org]),
        ),
      ),
    ).toBe(true);
    expect(
      await as(db, u, (q) => q("select id from organizations where id=$1", [org])),
    ).toHaveLength(1);
  });
  it("refus : anonyme, type LOGISTICS, nom vide, territoire inconnu ; autre utilisateur ne voit pas la candidature", async () => {
    const u = await mkUser(db, "cand2");
    expect(
      await denied(as(db, null, (q) => q("select organization_apply('SELLER','x y',null)"))),
    ).toBe(true);
    expect(
      await errorOf(
        as(db, u, (q) => q("select organization_apply('LOGISTICS','Prestataire',null)")),
      ),
    ).toMatch(/ne peut pas/);
    expect(await denied(as(db, u, (q) => q("select organization_apply('SELLER',' ',null)")))).toBe(
      true,
    );
    expect(
      await denied(
        as(db, u, (q) =>
          q("select organization_apply('SELLER','Nom','00000000-0000-0000-0000-000000000000')"),
        ),
      ),
    ).toBe(true);
    const org = await apply(u, "BUSINESS", "Pro fictif");
    expect(
      await as(db, w.u.buyer1, (q) => q("select id from organizations where id=$1", [org])),
    ).toHaveLength(0);
  });
  it("plafond de candidatures ouvertes par utilisateur (réglage de sécurité)", async () => {
    const u = await mkUser(db, "cand3");
    for (let i = 0; i < 3; i++) await apply(u, "SELLER", `Structure ${i}`);
    expect(
      await errorOf(as(db, u, (q) => q("select organization_apply('SELLER','Une de trop',null)"))),
    ).toMatch(/Trop de candidatures/);
  });
  it("parcours complet vendeur : soumission, instruction, validation par le manager -> rôle SELLER attribué automatiquement", async () => {
    const u = await mkUser(db, "cand4");
    const org = await apply(u, "SELLER", "Vendeur candidat", w.t1);
    await status(org, "submitted")(u);
    await db.admin.query(
      "insert into dossier_assignments (organization_id, user_id) values ($1,$2)",
      [org, w.u.commercialT1],
    );
    await status(org, "under_review")(w.u.commercialT1);
    expect((await roles(u)).map((r) => r.r)).toEqual(["BUYER"]);
    // le demandeur ne peut pas se valider lui-même
    expect(await denied(status(org, "validated")(u))).toBe(true);
    await status(org, "validated", "pièces conformes")(w.u.managerT1);
    expect((await roles(u)).map((r) => r.r).sort()).toEqual(["BUYER", "SELLER"]);
    // le rôle donne alors le droit de gérer ses boutiques, et seulement les siennes
    await as(
      db,
      u,
      (q) =>
        q("insert into stores (organization_id, name, status) values ($1,'Ma boutique','draft')", [
          org,
        ]),
      { commit: true },
    );
    expect(
      await denied(
        as(db, u, (q) =>
          q("insert into stores (organization_id, name, status) values ($1,'x','draft')", [w.orgA]),
        ),
      ),
    ).toBe(true);
  });
  it("parcours Business : validation -> rôle BUSINESS_BUYER ; rejet -> aucun rôle", async () => {
    const u = await mkUser(db, "cand5");
    const org = await apply(u, "BUSINESS", "Hôtel fictif", w.t1);
    await status(org, "submitted")(u);
    await db.admin.query(
      "insert into dossier_assignments (organization_id, user_id) values ($1,$2)",
      [org, w.u.commercialT1],
    );
    await status(org, "under_review")(w.u.commercialT1);
    await status(org, "validated", "ok")(w.u.managerT1);
    expect((await roles(u)).map((r) => r.r).sort()).toEqual(["BUSINESS_BUYER", "BUYER"]);
    const v = await mkUser(db, "cand6");
    const org2 = await apply(v, "BUSINESS", "Refusé fictif", w.t1);
    await status(org2, "submitted")(v);
    await status(org2, "rejected", "pièces manquantes")(w.u.managerT1);
    expect((await roles(v)).map((r) => r.r)).toEqual(["BUYER"]);
  });
  it("membre non propriétaire : aucune attribution automatique ; une validation répétée ne double pas le rôle", async () => {
    const owner = await mkUser(db, "cand7");
    const guest = await mkUser(db, "cand8");
    const org = await apply(owner, "SELLER", "Avec invité", w.t1);
    await db.admin.query(
      "insert into memberships (user_id, organization_id, status) values ($1,$2,'active')",
      [guest, org],
    );
    await status(org, "submitted")(owner);
    await db.admin.query(
      "insert into dossier_assignments (organization_id, user_id) values ($1,$2)",
      [org, w.u.commercialT1],
    );
    await status(org, "under_review")(w.u.commercialT1);
    await status(org, "validated", "ok")(w.u.managerT1);
    await status(org, "suspended", "contrôle")(w.u.managerT1);
    await status(org, "validated", "levée")(w.u.managerT1);
    expect((await roles(guest)).map((r) => r.r)).toEqual(["BUYER"]);
    expect((await roles(owner)).filter((r) => r.r === "SELLER")).toHaveLength(1);
  });
});
