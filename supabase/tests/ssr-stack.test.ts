import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createMobileSupabase, type SecureKeyValue } from "@mentouji/auth-native";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRateLimiter,
  createServerSupabase,
  guard,
  rateLimitKey,
  resolveSession,
  supabaseRateLimitStore,
  type CookieToSet,
} from "@mentouji/auth-ssr";

/**
 * Parcours SSR sur la VRAIE pile (GoTrue + PostgREST + PostgreSQL + courrier de test), avec le vrai code de @mentouji/auth-ssr.
 * Exécuté seulement si API_URL / ANON_KEY / SERVICE_ROLE_KEY / MAIL_URL sont définis (job CI `supabase-stack`).
 */
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY, MAIL_URL } = process.env;
const enabled = Boolean(API_URL && ANON_KEY && SERVICE_ROLE_KEY && MAIL_URL);

type Jar = { cookies: Map<string, CookieToSet>; written: CookieToSet[] };
const newJar = (from?: Jar): Jar => ({
  cookies: new Map(from ? [...from.cookies] : []),
  written: [],
});
const clientFor = (jar: Jar) =>
  createServerSupabase({
    url: API_URL!,
    anonKey: ANON_KEY!,
    secure: true,
    cookies: {
      getAll: () => [...jar.cookies.values()].map((c) => ({ name: c.name, value: c.value })),
      setAll: (list) => {
        for (const c of list) {
          jar.written.push(c);
          if (c.options?.maxAge === 0 || c.value === "") jar.cookies.delete(c.name);
          else jar.cookies.set(c.name, c);
        }
      },
    },
  });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mailTo = async (email: string): Promise<{ html: string; text: string }> => {
  for (let i = 0; i < 30; i++) {
    const list = (await (
      await fetch(`${MAIL_URL}/api/v1/search?query=${encodeURIComponent("to:" + email)}`)
    ).json()) as {
      messages?: { ID: string }[];
    };
    const id = list.messages?.[0]?.ID;
    if (id) {
      const m = (await (await fetch(`${MAIL_URL}/api/v1/message/${id}`)).json()) as {
        HTML: string;
        Text: string;
      };
      return { html: m.HTML, text: m.Text };
    }
    await sleep(500);
  }
  throw new Error(`Aucun e-mail reçu pour ${email}`);
};

describe.skipIf(!enabled)("SSR sur pile réelle (@mentouji/auth-ssr)", () => {
  const password = `Mj-${randomUUID()}`;
  const email = `ssr-${randomUUID().slice(0, 8)}@example.test`;
  let jar: Jar;
  let currentPw = password;
  const currentPassword = () => currentPw;

  beforeAll(async () => {
    const r = await fetch(`${API_URL}/auth/v1/signup`, {
      method: "POST",
      headers: { apikey: ANON_KEY!, "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    expect(r.status).toBe(200);
    jar = newJar();
    const { error } = await clientFor(jar).auth.signInWithPassword({ email, password });
    expect(error).toBeNull();
  });

  afterAll(async () => {
    const admin = createClient(API_URL!, SERVICE_ROLE_KEY!);
    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    for (const u of data.users.filter((x) => x.email?.startsWith("ssr-")))
      await admin.auth.admin.deleteUser(u.id);
  });

  it("connexion : cookies de session HttpOnly, Secure, SameSite=Lax, path=/", () => {
    expect(jar.written.length).toBeGreaterThan(0);
    for (const c of jar.written) {
      expect(c.options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    }
  });

  it("une requête suivante (nouveau client, mêmes cookies) est authentifiée côté serveur", async () => {
    const r = await resolveSession(clientFor(newJar(jar)));
    expect(r).toMatchObject({ status: "authenticated", aal: "aal1" });
    expect(guard(r, { requireMfa: true })).toMatchObject({ allow: false, reason: "mfa_required" });
    expect(guard(r, { requireMfa: false }).allow).toBe(true);
  });

  it("cookies falsifiés (jeton d'accès ET de renouvellement altérés) : anonyme", async () => {
    const forged = newJar(jar);
    for (const [k, c] of forged.cookies)
      forged.cookies.set(k, { ...c, value: c.value.replace(/[A-Za-z0-9]/g, "x") });
    expect((await resolveSession(clientFor(forged))).status).toBe("anonymous");
  });

  it("renouvellement : refreshSession émet de nouveaux cookies et la session reste valable", async () => {
    const j = newJar(jar);
    const before = JSON.stringify([...j.cookies.values()].map((c) => c.value));
    const { error } = await clientFor(j).auth.refreshSession();
    expect(error).toBeNull();
    expect(JSON.stringify([...j.cookies.values()].map((c) => c.value))).not.toBe(before);
    expect((await resolveSession(clientFor(newJar(j)))).status).toBe("authenticated");
  });

  it("déconnexion globale : un cookie volé AVANT la déconnexion est refusé immédiatement", async () => {
    const stolen = newJar(jar); // copie des cookies, comme un attaquant qui les aurait capturés
    const victim = newJar(jar);
    expect((await resolveSession(clientFor(stolen))).status).toBe("authenticated");
    await clientFor(victim).auth.signOut({ scope: "global" });
    expect(victim.cookies.size).toBe(0); // cookies purgés côté client
    expect((await resolveSession(clientFor(newJar(stolen)))).status).toBe("anonymous");
    const again = newJar();
    expect((await clientFor(again).auth.signInWithPassword({ email, password })).error).toBeNull(); // le compte reste utilisable
  });

  it("réinitialisation par e-mail (flux PKCE) : lien à usage unique, session établie, ancien mot de passe invalidé", async () => {
    const anon = newJar();
    await clientFor(anon).auth.resetPasswordForEmail(email, {
      redirectTo: "http://127.0.0.1:3000/auth/confirm",
    });
    const mail = await mailTo(email);
    const m = /href="([^"]*\/auth\/v1\/verify[^"]*)"/.exec(mail.html);
    expect(
      m,
      `lien de récupération absent du courriel : ${(mail.html + mail.text).slice(0, 600)}`,
    ).not.toBeNull();
    // Le lien passe par GoTrue (/verify) qui redirige vers l'application avec un code PKCE à usage unique.
    const hop = await fetch(m![1]!.replace(/&amp;/g, "&"), { redirect: "manual" });
    const location = hop.headers.get("location") ?? "";
    const code = new URL(location).searchParams.get("code");
    expect(code, `redirection sans code : ${location}`).not.toBeNull();
    const session = anon; // le vérificateur PKCE est dans les cookies du client demandeur
    const first = await clientFor(session).auth.exchangeCodeForSession(code!);
    expect(first.error).toBeNull();
    expect((await resolveSession(clientFor(newJar(session)))).status).toBe("authenticated");
    const reuse = await clientFor(newJar()).auth.exchangeCodeForSession(code!);
    expect(reuse.error).not.toBeNull(); // code déjà consommé / sans vérificateur
    const next = `Mj2-${randomUUID()}`;
    currentPw = next;
    expect((await clientFor(session).auth.updateUser({ password: next })).error).toBeNull();
    expect(
      (await clientFor(newJar()).auth.signInWithPassword({ email, password })).error,
    ).not.toBeNull();
    expect(
      (await clientFor(newJar()).auth.signInWithPassword({ email, password: next })).error,
    ).toBeNull();
  });

  it("mobile : session conservée dans le coffre (relance de l'app), révoquée à la déconnexion", async () => {
    const data = new Map<string, string>();
    const vault: SecureKeyValue = {
      getItem: async (k) => data.get(k) ?? null,
      setItem: async (k, v) => {
        expect(v.length, "valeur plus grande que la limite du coffre natif").toBeLessThanOrEqual(
          2048,
        );
        data.set(k, v);
      },
      deleteItem: async (k) => void data.delete(k),
    };
    const app = createMobileSupabase({ url: API_URL!, anonKey: ANON_KEY!, storage: vault });
    expect(
      (await app.auth.signInWithPassword({ email, password: currentPassword() })).error,
    ).toBeNull();
    expect(data.size).toBeGreaterThan(1);
    const relaunched = createMobileSupabase({ url: API_URL!, anonKey: ANON_KEY!, storage: vault });
    const { data: u } = await relaunched.auth.getUser();
    expect(u.user?.email).toBe(email);
    await relaunched.auth.signOut({ scope: "global" });
    expect(data.size).toBe(0);
    const again = createMobileSupabase({ url: API_URL!, anonKey: ANON_KEY!, storage: vault });
    expect((await again.auth.getUser()).data.user).toBeNull();
  });

  it("limitation de débit sur la vraie base, 40 requêtes concurrentes : exactement la limite passe", async () => {
    const service = createClient(API_URL!, SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const limiter = createRateLimiter(supabaseRateLimitStore(service), {
      limit: 5,
      windowMs: 3_600_000,
    });
    const key = rateLimitKey("login", `victime-${randomUUID()}@example.test`, "203.0.113.9");
    const res = await Promise.all(Array.from({ length: 40 }, () => limiter(key)));
    expect(res.filter((r) => r.allowed)).toHaveLength(5);
    expect(res.find((r) => !r.allowed)!.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("le limiteur n'est pas appelable avec la clé publique (déni de service ciblé impossible)", async () => {
    const anon = createClient(API_URL!, ANON_KEY!, { auth: { persistSession: false } });
    const r = await anon.rpc("rate_limit_hit", { p_key: "x", p_limit: 1, p_window_seconds: 60 });
    expect(r.error).not.toBeNull();
  });
});
