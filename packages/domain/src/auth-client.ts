export type Session = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
};
export type SignInResult =
  { ok: true; session: Session } | { ok: false; reason: "invalid" | "offline" | "unavailable" };
export type OrderRow = {
  id: string;
  status: string;
  total_cents: number | string;
  created_at: string;
  payment_method?: string | null;
};
export type OrdersResult =
  | { state: "ready"; items: OrderRow[] }
  | { state: "empty" | "error" | "offline" | "forbidden"; items: [] };

type Cfg = { url: string; anonKey: string };
const base = (url: string) => url.replace(/\/$/, "");

const toSession = (body: unknown): Session | null => {
  const b = body as Record<string, unknown> | null;
  const user = (b?.user ?? null) as { id?: unknown } | null;
  if (
    !b ||
    typeof b.access_token !== "string" ||
    typeof b.refresh_token !== "string" ||
    typeof user?.id !== "string"
  )
    return null;
  const expiresIn = typeof b.expires_in === "number" ? b.expires_in : 3600;
  return {
    accessToken: b.access_token,
    refreshToken: b.refresh_token,
    expiresAt: Math.floor(Date.now() / 1000) + expiresIn,
    userId: user.id,
  };
};

const token = async (
  cfg: Cfg,
  grant: "password" | "refresh_token",
  payload: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<SignInResult> => {
  let res: Response;
  try {
    res = await fetchImpl(`${base(cfg.url)}/auth/v1/token?grant_type=${grant}`, {
      method: "POST",
      headers: { apikey: cfg.anonKey, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, reason: "offline" };
  }
  // Même réponse pour mot de passe faux et compte inexistant (pas d'énumération) ; 5xx = service indisponible.
  if (res.status >= 500) return { ok: false, reason: "unavailable" };
  if (!res.ok) return { ok: false, reason: "invalid" };
  try {
    const session = toSession(await res.json());
    return session ? { ok: true, session } : { ok: false, reason: "unavailable" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
};

/** Connexion par mot de passe auprès du serveur d'authentification (clé publique uniquement, aucun secret côté appli). */
export const signInWithPassword = (
  cfg: Cfg,
  creds: { email: string; password: string },
  fetchImpl: typeof fetch = fetch,
): Promise<SignInResult> => token(cfg, "password", creds, fetchImpl);

/** Renouvelle une session avec le jeton de rafraîchissement (rotation : conserver le nouveau jeton). */
export const refreshSession = (
  cfg: Cfg,
  refreshToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SignInResult> => token(cfg, "refresh_token", { refresh_token: refreshToken }, fetchImpl);

/** Commandes de l'acheteur connecté : les droits sont ceux de la RLS (les siennes uniquement). */
export const fetchMyOrders = async (
  cfg: Cfg,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  limit = 20,
): Promise<OrdersResult> => {
  let res: Response;
  try {
    res = await fetchImpl(
      `${base(cfg.url)}/rest/v1/orders?select=id,status,total_cents,created_at,payment_method&order=created_at.desc&limit=${limit}`,
      {
        headers: {
          apikey: cfg.anonKey,
          authorization: `Bearer ${accessToken}`,
          accept: "application/json",
        },
      },
    );
  } catch {
    return { state: "offline", items: [] };
  }
  if (res.status === 401 || res.status === 403) return { state: "forbidden", items: [] };
  if (!res.ok) return { state: "error", items: [] };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { state: "error", items: [] };
  }
  if (!Array.isArray(body)) return { state: "error", items: [] };
  const items = body.filter(
    (r): r is OrderRow =>
      typeof r === "object" &&
      r !== null &&
      typeof (r as OrderRow).id === "string" &&
      typeof (r as OrderRow).status === "string",
  );
  return items.length === 0 ? { state: "empty", items: [] } : { state: "ready", items };
};
