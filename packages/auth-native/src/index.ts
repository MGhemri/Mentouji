import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Coffre clé/valeur sécurisé fourni par la plateforme (expo-secure-store : Keychain iOS / Keystore Android). */
export interface SecureKeyValue {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

/**
 * Les coffres natifs limitent la taille d'une valeur (≈ 2 Ko sur iOS) alors qu'une session Supabase la dépasse :
 * la valeur est découpée en fragments, avec un compteur. Lecture incohérente (fragment manquant) = absence de session.
 */
export const chunkedSecureStorage = (store: SecureKeyValue, chunkSize = 1800) => {
  const countKey = (k: string) => `${k}.n`;
  const partKey = (k: string, i: number) => `${k}.${i}`;
  const remove = async (key: string) => {
    const n = Number((await store.getItem(countKey(key))) ?? 0);
    for (let i = 0; i < n; i++) await store.deleteItem(partKey(key, i));
    await store.deleteItem(countKey(key));
  };
  return {
    async getItem(key: string): Promise<string | null> {
      const n = Number((await store.getItem(countKey(key))) ?? 0);
      if (!Number.isInteger(n) || n < 1) return null;
      let out = "";
      for (let i = 0; i < n; i++) {
        const part = await store.getItem(partKey(key, i));
        if (part === null) return null;
        out += part;
      }
      return out;
    },
    async setItem(key: string, value: string): Promise<void> {
      await remove(key);
      const parts = value.match(new RegExp(`[\\s\\S]{1,${chunkSize}}`, "g")) ?? [];
      for (let i = 0; i < parts.length; i++) await store.setItem(partKey(key, i), parts[i]!);
      await store.setItem(countKey(key), String(parts.length));
    },
    async removeItem(key: string): Promise<void> {
      await remove(key);
    },
  };
};

export type MobileSupabaseConfig = { url: string; anonKey: string; storage: SecureKeyValue };

/** Client mobile : clé publique uniquement, session dans le coffre sécurisé, renouvellement automatique, flux PKCE. */
export const createMobileSupabase = ({
  url,
  anonKey,
  storage,
}: MobileSupabaseConfig): SupabaseClient => {
  const parts = anonKey.split(".");
  if (parts.length === 3) {
    try {
      const role = (
        JSON.parse(atob(parts[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { role?: string }
      ).role;
      if (role === "service_role")
        throw new Error(
          "La clé de service ne doit jamais être embarquée dans une application mobile.",
        );
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("La clé")) throw e;
    }
  }
  return createClient(url, anonKey, {
    auth: {
      storage: chunkedSecureStorage(storage),
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });
};
