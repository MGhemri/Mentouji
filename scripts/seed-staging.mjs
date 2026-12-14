#!/usr/bin/env node
/**
 * Données de test FICTIVES pour la préproduction (dev.mentouji.com) UNIQUEMENT.
 *
 *   MENTOUJI_SEED_TARGET=staging SUPABASE_URL=https://api-dev.mentouji.com SERVICE_ROLE_KEY=… \
 *   DATABASE_URL=postgres://…@localhost/… SEED_PASSWORD=… node scripts/seed-staging.mjs
 *
 * Garde-fous (tous obligatoires, vérifiés AVANT tout accès réseau ou base) :
 *   1. MENTOUJI_SEED_TARGET doit valoir exactement « staging » ;
 *   2. SUPABASE_URL doit être https://api-dev.mentouji.com (ou localhost / 127.0.0.1 pour un essai local) ;
 *   3. DATABASE_URL doit viser la machine locale (localhost, 127.0.0.1, ::1 ou socket Unix) : jamais une base distante ;
 *   4. SEED_PASSWORD (12 caractères minimum) vient de l'environnement : aucun mot de passe n'est écrit dans le dépôt ni affiché.
 * Il n'existe volontairement aucun contournement.
 * Étapes : crée (ou remet à jour le mot de passe de) quatre comptes de test via l'API d'administration d'authentification, puis
 * rejoue supabase/seed/staging.sql (idempotent). L'administrateur est créé à part (iam.bootstrap_first_admin).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_API_HOSTS = new Set(["api-dev.mentouji.com", "localhost", "127.0.0.1"]);
const LOCAL_DB_HOSTS = new Set(["", "localhost", "127.0.0.1", "[::1]", "::1"]);
export const TEST_EMAILS = [
  "vendeur1-fictif@example.test",
  "vendeur2-fictif@example.test",
  "acheteur-fictif@example.test",
  "entreprise-fictif@example.test",
];

/** Retourne la liste des refus (vide si la cible est une préproduction autorisée). */
export const targetProblems = (env) => {
  const problems = [];
  if (env.MENTOUJI_SEED_TARGET !== "staging")
    problems.push("MENTOUJI_SEED_TARGET doit valoir « staging »");
  let api;
  try {
    api = new URL(env.SUPABASE_URL ?? "");
  } catch {
    problems.push("SUPABASE_URL absente ou invalide");
  }
  if (api) {
    if (!ALLOWED_API_HOSTS.has(api.hostname))
      problems.push(`SUPABASE_URL hors préproduction : ${api.hostname}`);
    else if (api.hostname === "api-dev.mentouji.com" && api.protocol !== "https:")
      problems.push("SUPABASE_URL de préproduction doit être en https");
  }
  let dbHost;
  try {
    // Les URL postgres:// avec socket Unix (?host=/var/run/postgresql) ont un nom d'hôte vide.
    const u = new URL(env.DATABASE_URL ?? "");
    dbHost = u.hostname;
    const viaSocket = u.searchParams.get("host");
    if (viaSocket && !viaSocket.startsWith("/")) dbHost = viaSocket;
  } catch {
    problems.push("DATABASE_URL absente ou invalide");
  }
  if (dbHost !== undefined && !LOCAL_DB_HOSTS.has(dbHost))
    problems.push(`DATABASE_URL doit viser la machine locale, pas ${dbHost}`);
  if ((env.SEED_PASSWORD ?? "").length < 12)
    problems.push("SEED_PASSWORD absent ou trop court (12 caractères minimum)");
  if (!env.SERVICE_ROLE_KEY) problems.push("SERVICE_ROLE_KEY absente");
  return problems;
};

const adminFetch = (env, p, init = {}) =>
  fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/admin${p}`, {
    ...init,
    headers: {
      apikey: env.SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
  });

/** Crée le compte, ou, s'il existe déjà, remet son mot de passe à la valeur de SEED_PASSWORD. */
const ensureUser = async (env, email) => {
  const created = await adminFetch(env, "/users", {
    method: "POST",
    body: JSON.stringify({
      email,
      password: env.SEED_PASSWORD,
      email_confirm: true,
      user_metadata: { fictif: true },
    }),
  });
  if (created.ok) return "créé";
  const list = await adminFetch(env, "/users?per_page=1000");
  if (!list.ok) throw new Error(`Lecture des comptes impossible (${list.status})`);
  const body = await list.json();
  const found = (body.users ?? body).find((u) => u.email === email);
  if (!found) throw new Error(`Création de ${email} refusée (${created.status})`);
  const upd = await adminFetch(env, `/users/${found.id}`, {
    method: "PUT",
    body: JSON.stringify({ password: env.SEED_PASSWORD, email_confirm: true }),
  });
  if (!upd.ok) throw new Error(`Mise à jour de ${email} refusée (${upd.status})`);
  return "existant (mot de passe remis à la valeur de SEED_PASSWORD)";
};

const main = async () => {
  const env = process.env;
  const problems = targetProblems(env);
  if (problems.length) {
    console.error("Refus : ce script ne s'exécute que sur la préproduction.");
    for (const p of problems) console.error(` - ${p}`);
    process.exit(2);
  }
  for (const email of TEST_EMAILS) console.log(`${email} : ${await ensureUser(env, email)}`);
  const sql = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "supabase",
    "seed",
    "staging.sql",
  );
  const r = spawnSync("psql", [env.DATABASE_URL, "-v", "ON_ERROR_STOP=1", "-q", "-f", sql], {
    stdio: "inherit",
  });
  if (r.status !== 0) {
    console.error("Le chargement SQL a échoué : rien n'a été validé (transaction annulée).");
    process.exit(r.status ?? 1);
  }
  console.log(
    "Données de test chargées (fictives). Créez l'administrateur à part : iam.bootstrap_first_admin.",
  );
};

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
