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
 * Écriture « d'abord la nouvelle, ensuite le remplacement » : les morceaux de la nouvelle session sont écrits sous une nouvelle génération,
 * puis un pointeur unique (`<clé>.n` = `génération.nombre`) bascule vers elle ; l'ancienne génération n'est effacée qu'après. Une écriture
 * interrompue laisse donc l'ancienne session intacte, jamais une session à moitié écrite ni absente.
 * Déconnexion : le pointeur est effacé en premier et un échec est PROPAGÉ (la déconnexion n'est confirmée que si plus rien n'est lisible).
 * Les anciens jetons du stockage non chiffré sont migrés à la première lecture puis effacés ; l'écriture et la déconnexion effacent aussi toute copie héritée.
 * Aucun jeton n'apparaît dans une erreur : une lecture illisible renvoie null (l'utilisateur se reconnecte).
 */
export const createSessionVault = (
  secure: KeyValueStore,
  legacy: KeyValueStore | null,
  chunkSize = 1500,
): SessionVault => {
  const pointerKey = (k: string) => `${k}.n`;
  const partKey = (k: string, gen: string, i: number) => `${k}.${gen}.${i}`;
  let counter = 0;
  const newGen = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
  const parsePointer = (raw: string | null): { gen: string; n: number } | null => {
    const m = /^([0-9a-z]{1,20})\.(\d{1,2})$/.exec(raw ?? "");
    if (!m) return null;
    const n = Number(m[2]);
    return n >= 1 && n <= 50 ? { gen: m[1]!, n } : null;
  };
  const dropParts = async (key: string, p: { gen: string; n: number }) => {
    for (let i = 0; i < p.n; i += 1)
      await secure.remove(partKey(key, p.gen, i)).catch(() => undefined);
  };
  /** Efface la session : le pointeur d'abord (échec propagé), les morceaux ensuite (au mieux : sans pointeur ils sont illisibles). */
  const clearSecure = async (key: string) => {
    const p = parsePointer(await secure.get(pointerKey(key)));
    await secure.remove(pointerKey(key));
    if (p) await dropParts(key, p);
  };
  const writeSecure = async (key: string, session: Session) => {
    const previous = parsePointer(await secure.get(pointerKey(key)).catch(() => null));
    const raw = JSON.stringify(session);
    const parts: string[] = [];
    for (let i = 0; i < raw.length; i += chunkSize) parts.push(raw.slice(i, i + chunkSize));
    const gen = newGen();
    try {
      for (let i = 0; i < parts.length; i += 1) await secure.set(partKey(key, gen, i), parts[i]!);
      await secure.set(pointerKey(key), `${gen}.${parts.length}`);
    } catch (e) {
      await dropParts(key, { gen, n: parts.length }); // l'ancienne session reste intacte
      throw e;
    }
    if (previous) await dropParts(key, previous);
  };
  const readSecure = async (key: string): Promise<Session | null> => {
    try {
      const p = parsePointer(await secure.get(pointerKey(key)));
      if (!p) return null;
      let raw = "";
      for (let i = 0; i < p.n; i += 1) {
        const part = await secure.get(partKey(key, p.gen, i));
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
    if (fromSecure) {
      // Une copie héritée en clair qui subsiste (suppression refusée lors de la migration) est retentée à chaque lecture.
      if (legacy) await legacy.remove(key).catch(() => undefined);
      return fromSecure;
    }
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
    if (session) {
      await writeSecure(key, session);
      if (legacy) await legacy.remove(key).catch(() => undefined);
    } else {
      await clearSecure(key);
      if (legacy) await legacy.remove(key); // échec propagé : une copie héritée lisible = déconnexion non confirmée
    }
  };
  return {
    read: (key) => serial(key, () => readOne(key)),
    write: (key, session) => serial(key, () => writeOne(key, session)),
  };
};
