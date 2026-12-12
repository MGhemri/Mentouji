import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Db, createDb, mkUser } from "./helpers";
import { type World, buildWorld } from "./fixtures";
import { type Postgrest, signJwt, startPostgrest } from "./postgrest";

/**
 * Tests HTTP réels : PostgREST (moteur d'API de Supabase) + PostgreSQL, JWT HS256 signés.
 * Limite assumée : GoTrue n'est pas exécuté (ses images ne sont pas joignables depuis l'environnement de développement);
 * l'émission des jetons et l'enrôlement MFA y sont simulés par la signature des claims `sub`, `role`, `aal`.
 */
let db: Db;
let api: Postgrest;
let w: World;
beforeAll(async () => {
  db = await createDb({ mfa: true }); // MFA exigée pour les rôles internes (défaut sûr)
  w = await buildWorld(db);
  await db.admin.query(
    "update iam_settings set bool_value = true where key = 'mfa_required_for_internal'",
  );
  api = await startPostgrest(db);
}, 120000);
afterAll(async () => {
  api?.stop();
  await db.drop();
});

const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describe("anon (sans jeton) via HTTP", () => {
  it("lit uniquement les boutiques actives d'organisations validées", async () => {
    const r = await api.call("/stores?select=id,name");
    expect(r.status).toBe(200);
    expect(ids(r.json)).toEqual([w.s.a1, w.s.b1].sort());
  });
  it("n'accède à aucune autre ressource ni RPC (401/403/404)", async () => {
    for (const path of [
      "/organizations",
      "/profiles",
      "/role_assignments",
      "/audit_events",
      "/memberships",
      "/iam_settings",
      "/dossier_assignments",
    ]) {
      const r = await api.call(path);
      expect([401, 403, 404], path).toContain(r.status);
    }
    const g = await api.call("/rpc/grant_role", {
      method: "POST",
      body: {
        p_user: w.u.buyer1,
        p_role: "ADMIN",
        p_scope_type: "global",
        p_scope_id: null,
        p_reason: "x",
      },
    });
    expect([401, 403, 404]).toContain(g.status);
    const b = await api.call("/rpc/bootstrap_first_admin", {
      method: "POST",
      body: { p_user: w.u.buyer1 },
    });
    expect([401, 403, 404]).toContain(b.status);
  });
  it("ne peut pas écrire", async () => {
    const r = await api.call("/stores", {
      method: "POST",
      body: { organization_id: w.orgA, name: "x" },
    });
    expect([401, 403]).toContain(r.status);
  });
});

describe("jetons invalides", () => {
  it("jeton signé avec un autre secret, expiré ou sans signature : 401", async () => {
    const forged = signJwt("a".repeat(64), { sub: w.u.admin, role: "authenticated", aal: "aal2" });
    expect((await api.call("/profiles", { token: forged })).status).toBe(401);
    const expired = signJwt(
      api.secret,
      { sub: w.u.admin, role: "authenticated", aal: "aal2" },
      { expiresInSec: -60 },
    );
    expect((await api.call("/profiles", { token: expired })).status).toBe(401);
    const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: w.u.admin, role: "authenticated" })).toString("base64url")}.`;
    expect((await api.call("/profiles", { token: none })).status).toBe(401);
  });
  it("un jeton valide ne peut pas réclamer un rôle SQL privilégié (postgres, service_role)", async () => {
    for (const role of ["postgres", "service_role", "authenticator"]) {
      const t = signJwt(api.secret, { sub: w.u.admin, role, aal: "aal2" });
      const r = await api.call("/profiles", { token: t });
      expect(r.status, role).not.toBe(200);
    }
  });
});

describe("utilisateurs authentifiés via HTTP", () => {
  it("BUYER : catalogue public seulement, aucune organisation, uniquement son profil", async () => {
    const t = api.token(w.u.buyer1);
    expect(ids((await api.call("/stores?select=id", { token: t })).json)).toEqual(
      [w.s.a1, w.s.b1].sort(),
    );
    expect((await api.call("/organizations", { token: t })).json).toEqual([]);
    expect(ids((await api.call("/profiles?select=id", { token: t })).json)).toEqual([w.u.buyer1]);
  });
  it("SELLER A : modifie sa boutique, pas celle d'un autre vendeur, ne publie pas", async () => {
    const t = api.token(w.u.sellerA);
    const ok = await api.call(`/stores?id=eq.${w.s.a2}`, {
      method: "PATCH",
      token: t,
      body: { name: "Via HTTP" },
    });
    expect(ok.status).toBe(200);
    expect(ok.json).toHaveLength(1);
    const other = await api.call(`/stores?id=eq.${w.s.b1}`, {
      method: "PATCH",
      token: t,
      body: { name: "piraté" },
    });
    expect(other.json).toEqual([]);
    const publish = await api.call(`/stores?id=eq.${w.s.a2}`, {
      method: "PATCH",
      token: t,
      body: { status: "active" },
    });
    expect(publish.status).toBeGreaterThanOrEqual(400);
    const created = await api.call("/stores", {
      method: "POST",
      token: t,
      body: { organization_id: w.orgA, name: "Créée via HTTP" },
    });
    expect(created.status).toBe(201);
    expect(created.json).toHaveLength(1);
    const roles = await api.call("/role_assignments", {
      method: "POST",
      token: t,
      body: { user_id: w.u.sellerA, role: "ADMIN" },
    });
    expect([401, 403]).toContain(roles.status);
  });
  it("RPC grant_role : refus pour un vendeur et un manager (42501)", async () => {
    for (const user of [w.u.sellerA, w.u.buyer1]) {
      const r = await api.call("/rpc/grant_role", {
        method: "POST",
        token: api.token(user),
        body: {
          p_user: w.u.buyer2,
          p_role: "COMMERCIAL",
          p_scope_type: "global",
          p_scope_id: null,
          p_reason: "x",
        },
      });
      expect(r.status).toBe(403);
      expect(r.json.code).toBe("42501");
    }
    const m = await api.call("/rpc/grant_role", {
      method: "POST",
      token: api.token(w.u.managerT1, "aal2"),
      body: {
        p_user: w.u.buyer2,
        p_role: "COMMERCIAL",
        p_scope_type: "global",
        p_scope_id: null,
        p_reason: "x",
      },
    });
    expect(m.status).toBe(403);
  });
  it("RPC set_organization_status : transitions, motif et permissions via HTTP", async () => {
    const man = api.token(w.u.managerT1, "aal2");
    const bad = await api.call("/rpc/set_organization_status", {
      method: "POST",
      token: man,
      body: { p_org: w.orgC, p_status: "validated", p_reason: "x" },
    });
    expect(bad.status).toBe(400); // 23514 : transition interdite (submitted -> validated)
    expect(bad.json.code).toBe("23514");
    const comm = api.token(w.u.commercialT1, "aal2");
    expect(
      (
        await api.call("/rpc/set_organization_status", {
          method: "POST",
          token: comm,
          body: { p_org: w.orgC, p_status: "under_review", p_reason: null },
        })
      ).status,
    ).toBe(204);
    const noReason = await api.call("/rpc/set_organization_status", {
      method: "POST",
      token: man,
      body: { p_org: w.orgC, p_status: "validated", p_reason: "" },
    });
    expect(noReason.status).toBe(400);
    expect(
      (
        await api.call("/rpc/set_organization_status", {
          method: "POST",
          token: man,
          body: { p_org: w.orgC, p_status: "validated", p_reason: "conforme (fictif)" },
        })
      ).status,
    ).toBe(204);
    const crossTerritory = await api.call("/rpc/set_organization_status", {
      method: "POST",
      token: api.token(w.u.managerT2, "aal2"),
      body: { p_org: w.orgA, p_status: "suspended", p_reason: "x" },
    });
    expect(crossTerritory.status).toBe(403);
  });
});

describe("AAL1 / AAL2 (MFA des rôles internes)", () => {
  it("un admin en aal1 n'a aucun pouvoir; en aal2 il lit tous les profils et attribue des rôles", async () => {
    const aal1 = await api.call("/profiles?select=id", { token: api.token(w.u.admin, "aal1") });
    expect(ids(aal1.json)).toEqual([w.u.admin]); // uniquement son propre profil
    const denied = await api.call("/rpc/grant_role", {
      method: "POST",
      token: api.token(w.u.admin, "aal1"),
      body: {
        p_user: w.u.buyer2,
        p_role: "COMMERCIAL",
        p_scope_type: "territory",
        p_scope_id: w.t1,
        p_reason: "test",
      },
    });
    expect(denied.status).toBe(403);
    const aal2 = await api.call("/profiles?select=id", { token: api.token(w.u.admin, "aal2") });
    expect(aal2.json.length).toBeGreaterThan(5);
    const ok = await api.call("/rpc/grant_role", {
      method: "POST",
      token: api.token(w.u.admin, "aal2"),
      body: {
        p_user: w.u.buyer2,
        p_role: "COMMERCIAL",
        p_scope_type: "territory",
        p_scope_id: w.t1,
        p_reason: "recrutement fictif",
      },
    });
    expect(ok.status).toBe(200);
  });
  it("un jeton aal2 de vendeur ne donne aucun droit supplémentaire", async () => {
    const r = await api.call("/organizations?select=id", { token: api.token(w.u.sellerA, "aal2") });
    expect(ids(r.json)).toEqual([w.orgA]);
  });
});

describe("révocation avec session existante (même jeton)", () => {
  it("retrait du rôle : le jeton déjà émis perd immédiatement ses droits", async () => {
    const u = await mkUser(db, "http-comm");
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'COMMERCIAL','territory',$2)",
      [u, w.t1],
    );
    await db.admin.query(
      "insert into dossier_assignments (organization_id, user_id) values ($1,$2)",
      [w.orgA, u],
    );
    const token = api.token(u, "aal2");
    expect(ids((await api.call("/organizations?select=id", { token })).json)).toEqual([w.orgA]);
    const ra = (
      await db.admin.query(
        "select id from role_assignments where user_id = $1 and role = 'COMMERCIAL'",
        [u],
      )
    ).rows[0].id;
    const rev = await api.call("/rpc/revoke_role", {
      method: "POST",
      token: api.token(w.u.admin, "aal2"),
      body: { p_assignment: ra, p_reason: "départ (fictif)" },
    });
    expect(rev.status).toBe(204);
    expect((await api.call("/organizations?select=id", { token })).json).toEqual([]); // même jeton
  });
  it("retrait de l'appartenance : le vendeur perd l'accès à sa boutique avec son jeton existant", async () => {
    const u = await mkUser(db, "http-seller");
    await db.admin.query(
      "insert into memberships (user_id, organization_id, status) values ($1,$2,'active')",
      [u, w.orgB],
    );
    await db.admin.query(
      "insert into role_assignments (user_id, role, scope_type, scope_id) values ($1,'SELLER','organization',$2)",
      [u, w.orgB],
    );
    const token = api.token(u);
    expect(ids((await api.call("/stores?select=id&status=eq.draft", { token })).json)).toEqual([
      w.s.b2,
    ]);
    const rev = await api.call("/rpc/revoke_membership", {
      method: "POST",
      token: api.token(w.u.sellerB),
      body: { p_org: w.orgB, p_user: u, p_reason: "fin de collaboration (fictif)" },
    });
    expect(rev.status).toBe(204);
    expect((await api.call("/stores?select=id&status=eq.draft", { token })).json).toEqual([]);
  });
  it("compte désactivé : le jeton existant ne donne plus rien", async () => {
    const t = api.token(w.u.bizX);
    expect(ids((await api.call("/organizations?select=id", { token: t })).json)).toEqual([w.orgX]);
    await db.admin.query("update profiles set disabled_at = now() where id = $1", [w.u.bizX]);
    expect((await api.call("/organizations?select=id", { token: t })).json).toEqual([]);
  });
});
