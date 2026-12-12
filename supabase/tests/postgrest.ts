import { createHmac, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import type { Db } from "./helpers";

/** Image épinglée par empreinte : PostgREST 16.7 (le vrai moteur HTTP de Supabase, hors GoTrue). */
export const POSTGREST_IMAGE =
  process.env.POSTGREST_IMAGE ??
  "postgrest/postgrest@sha256:0afce71736e4864fddcfe3c77b8cea5861e62252dba3639dc449ebfea6c643b4";

const b64 = (v: object | Buffer) =>
  Buffer.from(v instanceof Buffer ? v : JSON.stringify(v)).toString("base64url");

/** Émet un JWT HS256 comme le ferait GoTrue (claims sub/role/aal/exp). Les tests simulent GoTrue, ils ne l'exécutent pas. */
export const signJwt = (
  secret: string,
  claims: Record<string, unknown>,
  { expiresInSec = 3600 }: { expiresInSec?: number } = {},
): string => {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + expiresInSec,
    ...claims,
  });
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
};

export type Postgrest = {
  url: string;
  secret: string;
  token: (userId: string, aal?: "aal1" | "aal2") => string;
  call: (
    path: string,
    init?: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- corps JSON arbitraire de l'API
  ) => Promise<{ status: number; json: any }>;
  stop: () => void;
};

export const startPostgrest = async (db: Db): Promise<Postgrest> => {
  const secret = randomBytes(32).toString("hex");
  const port = 3100 + Math.floor(Math.random() * 800);
  const name = `mentouji-pgrst-${db.name}`;
  const dbUri = new URL(db.url);
  dbUri.username = "authenticator";
  dbUri.password = "authenticator";
  execFileSync(
    "docker",
    [
      "run",
      "-d",
      "--rm",
      "--network",
      "host",
      "--name",
      name,
      "-e",
      `PGRST_DB_URI=${dbUri.toString()}`,
      "-e",
      "PGRST_DB_SCHEMAS=public",
      "-e",
      "PGRST_DB_ANON_ROLE=anon",
      "-e",
      `PGRST_JWT_SECRET=${secret}`,
      "-e",
      `PGRST_SERVER_PORT=${port}`,
      "-e",
      "PGRST_DB_POOL=3",
      POSTGREST_IMAGE,
    ],
    { stdio: "pipe" },
  );
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${url}/`);
      if (r.status < 500) break;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 500));
    if (i === 59) throw new Error("PostgREST ne démarre pas");
  }
  return {
    url,
    secret,
    token: (userId, aal = "aal1") => signJwt(secret, { sub: userId, role: "authenticated", aal }),
    call: async (path, init = {}) => {
      const res = await fetch(`${url}${path}`, {
        method: init.method ?? "GET",
        headers: {
          "content-type": "application/json",
          prefer: "return=representation",
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
          ...init.headers,
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      return { status: res.status, json };
    },
    stop: () => {
      try {
        execFileSync("docker", ["rm", "-f", name], { stdio: "pipe" });
      } catch {
        /* déjà arrêté */
      }
    },
  };
};
