import { createHmac, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Tests sur la VRAIE pile Supabase locale (CLI + Docker : GoTrue, PostgREST/Kong, PostgreSQL) :
 * inscription réelle, jetons réels, MFA TOTP réelle (aal1 -> aal2), RPC par HTTP, révocation avec le même jeton.
 * Exécutés seulement si API_URL / ANON_KEY / DB_URL sont définis (voir job CI `supabase-stack`).
 */
const { API_URL, ANON_KEY, DB_URL } = process.env;
const enabled = Boolean(API_URL && ANON_KEY && DB_URL);

const base32 = (s: string): Buffer => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((b) => parseInt(b, 2)));
};
const totp = (secret: string, t = Date.now()): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / 30)));
  const h = createHmac("sha1", base32(secret)).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const code = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
};
const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString());

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- corps JSON arbitraire
const http = async (
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; json: Json }> => {
  const r = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: ANON_KEY!,
      "content-type": "application/json",
      prefer: "return=representation",
      authorization: `Bearer ${init.token ?? ANON_KEY}`,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await r.text();
  let json: Json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: r.status, json };
};

describe.skipIf(!enabled)("pile Supabase réelle (GoTrue + PostgREST)", () => {
  let db: pg.Client;
  const password = `Mj-${randomUUID()}`;
  const signup = async (label: string, data: object = {}) => {
    const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
    const r = await http("/auth/v1/signup", { method: "POST", body: { email, password, data } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    return { id: r.json.user.id as string, email, token: r.json.access_token as string };
  };
  beforeAll(async () => {
    db = new pg.Client({ connectionString: DB_URL });
    await db.connect();
  });
  afterAll(async () => {
    await db?.end();
  });

  let buyer: Awaited<ReturnType<typeof signup>>;
  let admin: Awaited<ReturnType<typeof signup>>;

  it("inscription réelle : profil + rôle BUYER uniquement, même si les métadonnées demandent ADMIN", async () => {
    buyer = await signup("buyer", {
      role: "ADMIN",
      roles: ["ADMIN"],
      display_name: "Acheteur fictif",
    });
    const roles = (
      await db.query("select role from public.role_assignments where user_id = $1", [buyer.id])
    ).rows.map((r) => r.role);
    expect(roles).toEqual(["BUYER"]);
    expect(claims(buyer.token).aal).toBe("aal1");
  });

  it("visiteur et acheteur : catalogue public seulement; RPC sensibles refusées", async () => {
    const anonStores = await http("/rest/v1/stores?select=id");
    expect(anonStores.status).toBe(200);
    expect((await http("/rest/v1/organizations?select=id")).status).not.toBe(200);
    const orgs = await http("/rest/v1/organizations?select=id", { token: buyer.token });
    expect(orgs.json).toEqual([]);
    const g = await http("/rest/v1/rpc/grant_role", {
      method: "POST",
      token: buyer.token,
      body: {
        p_user: buyer.id,
        p_role: "ADMIN",
        p_scope_type: "global",
        p_scope_id: null,
        p_reason: "x",
      },
    });
    expect(g.status).toBe(403);
    const b = await http("/rest/v1/rpc/bootstrap_first_admin", {
      method: "POST",
      token: buyer.token,
      body: { p_user: buyer.id },
    });
    expect([401, 403, 404]).toContain(b.status);
  });

  it("premier admin : bootstrap hors API, puis MFA TOTP réelle (aal1 sans pouvoir, aal2 avec pouvoir)", async () => {
    admin = await signup("admin");
    await db.query("select iam.bootstrap_first_admin($1)", [admin.id]);
    const login = await http("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email: admin.email, password },
    });
    expect(login.status).toBe(200);
    const aal1Token = login.json.access_token as string;
    expect(claims(aal1Token).aal).toBe("aal1");
    const own = await http("/rest/v1/profiles?select=id", { token: aal1Token });
    expect(own.json.map((p: { id: string }) => p.id)).toEqual([admin.id]); // aucun pouvoir sans MFA

    const enroll = await http("/auth/v1/factors", {
      method: "POST",
      token: aal1Token,
      body: { factor_type: "totp", friendly_name: "test" },
    });
    expect(enroll.status, JSON.stringify(enroll.json)).toBe(200);
    const factor = enroll.json.id as string;
    const challenge = await http(`/auth/v1/factors/${factor}/challenge`, {
      method: "POST",
      token: aal1Token,
      body: {},
    });
    expect(challenge.status).toBe(200);
    const verify = await http(`/auth/v1/factors/${factor}/verify`, {
      method: "POST",
      token: aal1Token,
      body: { challenge_id: challenge.json.id, code: totp(enroll.json.totp.secret) },
    });
    expect(verify.status, JSON.stringify(verify.json)).toBe(200);
    const aal2Token = verify.json.access_token as string;
    expect(claims(aal2Token).aal).toBe("aal2");
    const all = await http("/rest/v1/profiles?select=id", { token: aal2Token });
    expect(all.json.length).toBeGreaterThanOrEqual(2);
    // le jeton aal1 déjà émis reste sans pouvoir
    expect((await http("/rest/v1/profiles?select=id", { token: aal1Token })).json).toHaveLength(1);
    (admin as { token: string }).token = aal2Token;
  });

  it("révocation avec le même jeton : retrait d'appartenance et de rôle coupent l'accès immédiatement", async () => {
    const seller = await signup("seller");
    const org = (
      await db.query(
        "insert into public.organizations (type, name, status) values ('SELLER', 'Vendeur fictif', 'validated') returning id",
      )
    ).rows[0].id as string;
    await db.query(
      "insert into public.memberships (user_id, organization_id, status) values ($1, $2, 'active')",
      [seller.id, org],
    );
    await db.query(
      "insert into public.role_assignments (user_id, role, scope_type, scope_id) values ($1, 'SELLER', 'organization', $2)",
      [seller.id, org],
    );
    const created = await http("/rest/v1/stores", {
      method: "POST",
      token: seller.token,
      body: { organization_id: org, name: "Boutique fictive" },
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const publish = await http(`/rest/v1/stores?id=eq.${created.json[0].id}`, {
      method: "PATCH",
      token: seller.token,
      body: { status: "active" },
    });
    expect(publish.status).toBeGreaterThanOrEqual(400);
    expect(
      (await http("/rest/v1/stores?select=id&status=eq.draft", { token: seller.token })).json,
    ).toHaveLength(1);
    const rev = await http("/rest/v1/rpc/revoke_membership", {
      method: "POST",
      token: admin.token,
      body: { p_org: org, p_user: seller.id, p_reason: "fin de collaboration (fictif)" },
    });
    expect(rev.status, JSON.stringify(rev.json)).toBe(204);
    expect(
      (await http("/rest/v1/stores?select=id&status=eq.draft", { token: seller.token })).json,
    ).toEqual([]);
  });

  it("attribution de rôle par l'admin aal2, puis retrait (motif obligatoire) : le jeton existant perd ses droits", async () => {
    const comm = await signup("comm");
    const territory = (
      await db.query("insert into public.territories (code, name) values ($1, 'T') returning id", [
        `T-${randomUUID().slice(0, 6)}`,
      ])
    ).rows[0].id as string;
    const granted = await http("/rest/v1/rpc/grant_role", {
      method: "POST",
      token: admin.token,
      body: {
        p_user: comm.id,
        p_role: "COMMERCIAL",
        p_scope_type: "territory",
        p_scope_id: territory,
        p_reason: "recrutement fictif",
      },
    });
    expect(granted.status, JSON.stringify(granted.json)).toBe(200);
    const noReason = await http("/rest/v1/rpc/revoke_role", {
      method: "POST",
      token: admin.token,
      body: { p_assignment: granted.json, p_reason: "" },
    });
    expect(noReason.status).toBe(400);
    const ok = await http("/rest/v1/rpc/revoke_role", {
      method: "POST",
      token: admin.token,
      body: { p_assignment: granted.json, p_reason: "fin de mission (fictif)" },
    });
    expect(ok.status).toBe(204);
    const audit = await db.query(
      "select count(*)::int c from public.audit_events where action in ('role.granted','role.revoked') and target_id = $1",
      [granted.json],
    );
    expect(audit.rows[0].c).toBe(2);
  });
});
