/**
 * Contrat d'API /v1 (docs/ARCHITECTURE.md « API ») : erreurs stables, pagination à liste blanche, en-têtes.
 * Pur et sans dépendance : utilisé par les routes serveur et testé sans réseau. Les garanties (droits, atomicité,
 * idempotence) restent en base ; cette couche ne fait que les exposer de façon stable.
 */
export const API_ERROR_CODES = [
  "unauthenticated",
  "forbidden",
  "not_found",
  "validation_failed",
  "conflict",
  "idempotency_key_reused",
  "rate_limited",
  "internal",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export type ApiErrorBody = { error: { code: ApiErrorCode; message: string; requestId: string } };

const HTTP_STATUS: Record<ApiErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  validation_failed: 422,
  conflict: 409,
  idempotency_key_reused: 422,
  rate_limited: 429,
  internal: 500,
};
export const httpStatusFor = (code: ApiErrorCode): number => HTTP_STATUS[code];

/** Traduit une erreur PostgreSQL (SQLSTATE + message) en erreur d'API stable ; jamais de détail interne exposé. */
export const mapDbError = (sqlstate: string | undefined, message: string): ApiErrorCode => {
  if (/Clé d.idempotence réutilisée/.test(message)) return "idempotency_key_reused";
  switch (sqlstate) {
    case "42501":
      return /Authentification requise/.test(message) ? "unauthenticated" : "forbidden";
    case "P0002":
      return "not_found";
    case "23514":
    case "22023":
    case "22P02":
      return "validation_failed";
    case "23505":
    case "40001":
    case "40P01":
      return "conflict";
    default:
      return "internal";
  }
};

/** Messages exposés : ceux des règles métier (codes maîtrisés) ; le reste est masqué. */
export const publicMessage = (code: ApiErrorCode, dbMessage: string): string =>
  code === "internal" ? "Erreur interne." : dbMessage.slice(0, 300);

export const toErrorBody = (
  code: ApiErrorCode,
  dbMessage: string,
  requestId: string,
): ApiErrorBody => ({ error: { code, message: publicMessage(code, dbMessage), requestId } });

export const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;
/** Reprend l'identifiant fourni s'il est sûr, sinon en génère un (jamais de contenu libre dans les journaux). */
export const requestIdFrom = (
  provided: string | null | undefined,
  generate: () => string,
): string => (provided && REQUEST_ID_RE.test(provided) ? provided : generate());

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
export const parseIdempotencyKey = (header: string | null | undefined): string | null =>
  header && IDEMPOTENCY_KEY_RE.test(header) ? header : null;

export type Page = { limit: number; offset: number; sort: string; dir: "asc" | "desc" };
export type PageRules = {
  maxLimit: number;
  defaultLimit: number;
  sortable: readonly string[];
  defaultSort: string;
};

/** Pagination et tri à liste blanche : un paramètre inconnu ou hors bornes est une erreur, jamais ignoré en silence. */
export const parsePage = (
  query: Record<string, string | undefined>,
  rules: PageRules,
): { ok: true; page: Page } | { ok: false; message: string } => {
  const limit = query.limit === undefined ? rules.defaultLimit : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > rules.maxLimit)
    return { ok: false, message: `limit doit être un entier entre 1 et ${rules.maxLimit}` };
  if (!Number.isInteger(offset) || offset < 0) return { ok: false, message: "offset invalide" };
  const sort = query.sort ?? rules.defaultSort;
  if (!rules.sortable.includes(sort)) return { ok: false, message: "tri non autorisé" };
  const dir = query.dir ?? "asc";
  if (dir !== "asc" && dir !== "desc") return { ok: false, message: "dir invalide" };
  return { ok: true, page: { limit, offset, sort, dir } };
};
