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
import zlib from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_API_HOSTS = new Set(["api-dev.mentouji.com", "localhost", "127.0.0.1"]);
const LOCAL_DB_HOSTS = new Set(["", "localhost", "127.0.0.1", "[::1]", "::1"]);
export const TEST_EMAILS = [
  "vendeur1-fictif@example.test",
  "vendeur2-fictif@example.test",
  "acheteur-fictif@example.test",
  "entreprise-fictif@example.test",
  // Équipe interne de test (l'administrateur est créé à part) : un compte par rôle.
  "manager-fictif@example.test",
  "comptable-fictif@example.test",
  "juriste-fictif@example.test",
  "support-fictif@example.test",
  "moderateur-fictif@example.test",
  "commercial-fictif@example.test",
];

// Visuels fictifs : images PNG unies générées ici (aucune image réelle, aucun droit d'auteur), 3 par produit.
const PRODUCTS = [
  ["d0000000-0000-4000-8000-000000000001", [0x6b, 0x7a, 0x2c]],
  ["d0000000-0000-4000-8000-000000000002", [0xd9, 0x95, 0x32]],
  ["d0000000-0000-4000-8000-000000000003", [0x8a, 0x4b, 0x25]],
  ["d0000000-0000-4000-8000-000000000004", [0xa6, 0x4b, 0x25]],
  ["d0000000-0000-4000-8000-000000000005", [0xa5, 0x2d, 0x32]],
];
const KINDS = ["main", "label", "extra"];
export const makePng = ([r, g, b], variant) => {
  const w = 480;
  const h = 360;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    for (let x = 0; x < w; x++) {
      // Dégradé léger, plus une bande claire différente selon la variante : les trois visuels d'un produit se distinguent.
      const shade = 1 - (x + y) / (w + h) / 2;
      const band = Math.abs(y - (60 + variant * 110)) < 24 ? 70 : 0;
      const o = row + 1 + x * 3;
      raw[o] = Math.min(255, Math.round(r * shade) + band);
      raw[o + 1] = Math.min(255, Math.round(g * shade) + band);
      raw[o + 2] = Math.min(255, Math.round(b * shade) + band);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8 bits
  ihdr[9] = 2; // RVB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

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
  // Visuels : envoi au stockage public « produits », puis enregistrement (taille réelle) ; rejouable (écrase le même chemin).
  const values = [];
  for (const [i, [productId, color]] of PRODUCTS.entries()) {
    for (const [k, kind] of KINDS.entries()) {
      const id = `d1000000-0000-4000-8000-${String(i * 10 + k + 1).padStart(12, "0")}`;
      const png = makePng(color, k);
      const up = await fetch(`${env.SUPABASE_URL}/storage/v1/object/produits/${productId}/${id}`, {
        method: "POST",
        headers: {
          apikey: env.SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`,
          "Content-Type": "image/png",
          "x-upsert": "true",
        },
        body: png,
      });
      if (!up.ok) throw new Error(`Envoi du visuel ${id} refusé (${up.status})`);
      values.push(`('${id}','${productId}','${kind}',${k},${png.length})`);
    }
  }
  const photos = spawnSync(
    "psql",
    [
      env.DATABASE_URL,
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-c",
      `insert into public.product_photos (id, product_id, kind, storage_path, mime_type, size_bytes, position, created_by)
       select v.id::uuid, v.pid::uuid, v.kind::public.photo_kind, v.pid || '/' || v.id, 'image/png', v.size, v.pos,
              (select id from auth.users where email = 'vendeur1-fictif@example.test')
         from (values ${values.join(",")}) as v(id, pid, kind, pos, size)
       on conflict (id) do update set size_bytes = excluded.size_bytes, kind = excluded.kind, position = excluded.position`,
    ],
    { stdio: "inherit" },
  );
  if (photos.status !== 0) {
    console.error("L'enregistrement des visuels a échoué.");
    process.exit(photos.status ?? 1);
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
