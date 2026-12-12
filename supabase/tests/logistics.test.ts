import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, denied, errorOf, mkMember, mkOrg, mkUser, type Db, createDb } from "./helpers";
import { buildWorld, type World } from "./fixtures";

/** Mentouji Logistics : fondations (acteur partenaire, isolation, configuration administrée). Données fictives. */
let db: Db;
let w: World;
let orgL: string;
let orgL2: string;
let op1: string;
let op2: string;
beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  orgL = await mkOrg(db, "LOGISTICS", "Prestataire fictif 1", w.t1);
  orgL2 = await mkOrg(db, "LOGISTICS", "Prestataire fictif 2", w.t2);
  op1 = await mkUser(db, "logop1");
  op2 = await mkUser(db, "logop2");
  await mkMember(db, op1, orgL);
  await mkMember(db, op2, orgL2);
  const grant = (u: string, o: string) =>
    as(
      db,
      w.u.admin,
      (q) => q("select grant_role($1,'LOGISTICS_OPERATOR','organization',$2,'fondations')", [u, o]),
      { commit: true, aal: "aal2" },
    );
  await grant(op1, orgL);
  await grant(op2, orgL2);
});
afterAll(async () => db.drop());

const adm = { commit: true, aal: "aal2" } as const;

describe("Logistics : cohérence rôle / organisation", () => {
  it("LOGISTICS_OPERATOR refusé sur une organisation vendeur ou Business ; SELLER et BUSINESS_BUYER refusés sur Logistics", async () => {
    const u = await mkUser(db, "croise2");
    for (const org of [w.orgA, w.orgX, orgL]) await mkMember(db, u, org);
    const g = (role: string, org: string) =>
      errorOf(
        as(
          db,
          w.u.admin,
          (q) => q("select grant_role($1,$2,'organization',$3,'t')", [u, role, org]),
          { aal: "aal2" },
        ),
      );
    expect(await g("LOGISTICS_OPERATOR", w.orgA)).toMatch(/incompatible/);
    expect(await g("LOGISTICS_OPERATOR", w.orgX)).toMatch(/incompatible/);
    expect(await g("SELLER", orgL)).toMatch(/incompatible/);
    expect(await g("BUSINESS_BUYER", orgL)).toMatch(/incompatible/);
  });
  it("le rôle exige une portée organisation", async () => {
    const u = await mkUser(db, "portee2");
    expect(
      await denied(
        as(
          db,
          w.u.admin,
          (q) => q("select grant_role($1,'LOGISTICS_OPERATOR','global',null,'t')", [u]),
          { aal: "aal2" },
        ),
      ),
    ).toBe(true);
  });
});

describe("Logistics : isolation et privilèges minimaux", () => {
  it("un opérateur ne voit que son organisation ; ni vendeurs, ni Business, ni autre prestataire", async () => {
    const rows = await as(db, op1, (q) => q<{ id: string }>("select id from organizations"));
    expect(rows.map((r) => r.id)).toEqual([orgL]);
  });
  it("un opérateur ne gère ni boutiques, ni configuration, ni rôles ; il ne voit que les boutiques publiées", async () => {
    expect(
      await denied(
        as(db, op1, (q) =>
          q("insert into stores (organization_id, name, status) values ($1,'x','draft')", [orgL]),
        ),
      ),
    ).toBe(true);
    expect(
      await denied(as(db, op1, (q) => q("select grant_role($1,'ADMIN','global',null,'x')", [op1]))),
    ).toBe(true);
    expect(
      await denied(
        as(db, op1, (q) => q("select logistics_upsert_provider($1,'x','active','x')", [orgL])),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(db, op1, (q) =>
          q("select config_create_draft('logistics.x','global',null,0,now(),null,'{}','x')"),
        ),
      ),
    ).toBe(true);
    // Seules les boutiques publiées (visibilité publique par conception) sont visibles ; aucun brouillon ni dossier.
    const seen = await as(db, op1, (q) => q<{ status: string }>("select status from stores"));
    expect(seen.every((r) => r.status === "active")).toBe(true);
  });
  it("acheteurs, vendeurs, Business et commerciaux ne configurent pas la logistique", async () => {
    for (const u of [w.u.buyer1, w.u.sellerA, w.u.bizX, w.u.commercialT1, w.u.managerT1]) {
      expect(
        await denied(
          as(db, u, (q) => q("select logistics_upsert_provider($1,'x','draft','x')", [orgL]), {
            aal: "aal2",
          }),
        ),
        u,
      ).toBe(true);
    }
  });
});

describe("Logistics : configuration par l'administration", () => {
  let provider: string;
  it("l'administrateur crée un prestataire (organisation validée requise pour l'activer) et un hub, avec motif et audit", async () => {
    const draftOrg = await mkOrg(db, "LOGISTICS", "Non validée", w.t1, "submitted");
    expect(
      await denied(
        as(
          db,
          w.u.admin,
          (q) => q("select logistics_upsert_provider($1,'P','active','x')", [draftOrg]),
          adm,
        ),
      ),
    ).toBe(true);
    expect(
      await denied(
        as(
          db,
          w.u.admin,
          (q) => q("select logistics_upsert_provider($1,'P','active','')", [orgL]),
          adm,
        ),
      ),
    ).toBe(true);
    provider = (
      await as(
        db,
        w.u.admin,
        (q) =>
          q<{ id: string }>(
            "select logistics_upsert_provider($1,'Prestataire 1','active','qualification') id",
            [orgL],
          ),
        adm,
      )
    )[0]!.id;
    await as(
      db,
      w.u.admin,
      (q) =>
        q("select logistics_upsert_hub($1,null,'Hub fictif',$2,'draft','création')", [
          provider,
          w.t1,
        ]),
      adm,
    );
    const n = Number(
      (await db.admin.query("select count(*) n from audit_events where action like 'logistics.%'"))
        .rows[0].n,
    );
    expect(n).toBe(2);
  });
  it("un prestataire doit être une organisation de type LOGISTICS", async () => {
    expect(
      await errorOf(
        db.admin.query("insert into logistics_providers (organization_id, name) values ($1,'x')", [
          w.orgA,
        ]),
      ),
    ).toMatch(/LOGISTICS/);
  });
  it("un opérateur lit son prestataire et ses hubs, pas ceux d'un autre", async () => {
    expect(await as(db, op1, (q) => q("select id from logistics_providers"))).toHaveLength(1);
    expect(await as(db, op1, (q) => q("select id from hubs"))).toHaveLength(1);
    expect(await as(db, op2, (q) => q("select id from logistics_providers"))).toHaveLength(0);
    expect(await as(db, op2, (q) => q("select id from hubs"))).toHaveLength(0);
    expect(await as(db, w.u.buyer1, (q) => q("select id from hubs"))).toHaveLength(0);
  });
  it("le défaut sûr reste mono-boutique : les drapeaux multi-boutiques sont désactivés", async () => {
    for (const f of ["logistics.multi_store.b2c", "logistics.multi_store.b2b"]) {
      const r = await as(db, w.u.buyer1, (q) =>
        q<{ e: boolean }>("select feature_enabled($1) e", [f]),
      );
      expect(r[0]!.e).toBe(false);
    }
  });
});
