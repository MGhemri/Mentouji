import type { Session } from "./auth-client";

/** Stockage clé-valeur minimal (coffre natif Keychain/Keystore, ou stockage hérité non chiffré à migrer). */
export type KeyValueStore = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
};

export type SessionVault = {
  read: (key: string) => Promise<Session | null>;
  write: (key: string, session: Session | null) => Promise<void>;
};

const isSession = (v: unknown): v is Session => {
  const s = v as Partial<Session> | null;
  return (
    !!s &&
    typeof s.accessToken === "string" &&
    typeof s.refreshToken === "string" &&
    typeof s.expiresAt === "number" &&
    typeof s.userId === "string"
  );
};
const parse = (raw: string | null): Session | null => {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isSession(v) ? v : null;
  } catch {
    return null;
  }
};

/**
 * Session mobile dans un coffre chiffré par l'OS. Les valeurs sont découpées en morceaux (les coffres natifs limitent la taille d'une entrée).
 * Les anciens jetons du stockage non chiffré sont migrés à la première lecture puis effacés ; l'écriture et la déconnexion effacent aussi toute copie héritée.
 * Aucun jeton n'apparaît dans une erreur : une lecture illisible renvoie null (l'utilisateur se reconnecte).
 */
export const createSessionVault = (
  secure: KeyValueStore,
  legacy: KeyValueStore | null,
  chunkSize = 1500,
): SessionVault => {
  const countKey = (k: string) => `${k}.n`;
  const partKey = (k: string, i: number) => `${k}.${i}`;
  const clearSecure = async (key: string) => {
    const n = Number(await secure.get(countKey(key)).catch(() => null));
    if (Number.isInteger(n) && n > 0 && n < 50)
      for (let i = 0; i < n; i += 1) await secure.remove(partKey(key, i)).catch(() => undefined);
    await secure.remove(countKey(key)).catch(() => undefined);
  };
  const writeSecure = async (key: string, session: Session) => {
    await clearSecure(key);
    const raw = JSON.stringify(session);
    const parts: string[] = [];
    for (let i = 0; i < raw.length; i += chunkSize) parts.push(raw.slice(i, i + chunkSize));
    for (let i = 0; i < parts.length; i += 1) await secure.set(partKey(key, i), parts[i]!);
    await secure.set(countKey(key), String(parts.length));
  };
  const readSecure = async (key: string): Promise<Session | null> => {
    try {
      const n = Number(await secure.get(countKey(key)));
      if (!Number.isInteger(n) || n < 1 || n > 50) return null;
      let raw = "";
      for (let i = 0; i < n; i += 1) {
        const part = await secure.get(partKey(key, i));
        if (part === null) return null;
        raw += part;
      }
      return parse(raw);
    } catch {
      return null;
    }
  };
  // Une seule opération à la fois par clé : une déconnexion ne peut pas être dépassée par une écriture plus ancienne encore en cours.
  const tails = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, op: () => Promise<T>): Promise<T> => {
    const run = (tails.get(key) ?? Promise.resolve()).then(op, op);
    tails.set(
      key,
      run.catch(() => undefined),
    );
    return run;
  };
  const readOne = async (key: string): Promise<Session | null> => {
    const fromSecure = await readSecure(key);
    if (fromSecure) return fromSecure;
    if (!legacy) return null;
    const old = parse(await legacy.get(key).catch(() => null));
    if (!old) return null;
    try {
      await writeSecure(key, old);
      await legacy.remove(key);
    } catch {
      // Le coffre refuse l'écriture : la session reste utilisable, la copie héritée est conservée pour un nouvel essai.
    }
    return old;
  };
  const writeOne = async (key: string, session: Session | null) => {
    if (session) await writeSecure(key, session);
    else await clearSecure(key);
    if (legacy) await legacy.remove(key).catch(() => undefined);
  };
  return {
    read: (key) => serial(key, () => readOne(key)),
    write: (key, session) => serial(key, () => writeOne(key, session)),
  };
};
