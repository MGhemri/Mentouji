import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import {
  createSessionVault,
  refreshSession,
  signInWithPassword,
  type Session,
} from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { PrimaryButton } from "./index";
import { Card, Txt } from "./kit";

type Cfg = { url: string; anonKey: string } | null;

// Jetons dans le coffre natif (Keychain iOS / Keystore Android). Les anciennes copies d'AsyncStorage (non chiffré) sont migrées puis effacées.
// Les clés du coffre natif n'acceptent que lettres, chiffres, « . », « - » et « _ » : les clés des applications y satisfont.
const vault = createSessionVault(
  {
    get: (k) => SecureStore.getItemAsync(k),
    set: (k, v) => SecureStore.setItemAsync(k, v),
    remove: (k) => SecureStore.deleteItemAsync(k),
  },
  {
    get: (k) => AsyncStorage.getItem(k),
    set: (k, v) => AsyncStorage.setItem(k, v),
    remove: (k) => AsyncStorage.removeItem(k),
  },
);
const read = (key: string): Promise<Session | null> => vault.read(key);

export type Auth = {
  session: Session | null;
  booting: boolean;
  error: "invalid" | "offline" | "unavailable" | "logout" | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Jeton valide (renouvelé une seule fois si expiré) ou null : l'appelant retombe alors sur l'écran de connexion. */
  token: () => Promise<string | null>;
};

/** Session utilisateur persistée (une clé par application). Sans serveur configuré (`cfg` nul) : jamais de session. */
export const useSession = (cfg: Cfg, storageKey: string): Auth => {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState<Auth["error"]>(null);
  const wipe = useRef(0);
  const stable = useMemo(() => cfg, [cfg?.url, cfg?.anonKey]);
  const save = useCallback(
    async (s: Session | null) => {
      if (s) wipe.current += 1; // une nouvelle session annule tout nettoyage de déconnexion en attente
      setSession(s);
      try {
        await vault.write(storageKey, s);
      } catch {
        // Écriture refusée : la session reste utilisable en mémoire. Une déconnexion NON confirmée est signalée et réessayée,
        // car des identifiants lisibles resteraient dans le coffre (l'utilisateur serait reconnecté au redémarrage).
        if (s) return;
        setError("logout");
        const attempt = ++wipe.current;
        setTimeout(() => {
          // un nouveau login ou une autre déconnexion entre-temps annule ce nettoyage : il n'efface jamais une session plus récente
          if (attempt !== wipe.current) return;
          void vault
            .write(storageKey, null)
            .then(() => attempt === wipe.current && setError(null))
            .catch(() => undefined);
        }, 3000);
      }
    },
    [storageKey],
  );
  useEffect(() => {
    void read(storageKey).then((s) => {
      if (s) setSession(s);
      setBooting(false);
    });
  }, [storageKey]);
  const login = async (email: string, password: string) => {
    if (!stable) return;
    setError(null);
    const r = await signInWithPassword(stable, { email: email.trim(), password });
    if (!r.ok) return setError(r.reason);
    await save(r.session);
  };
  const logout = async () => save(null);
  const token = async () => {
    if (!stable || !session) return null;
    if (session.expiresAt - 30 > Math.floor(Date.now() / 1000)) return session.accessToken;
    const next = await refreshSession(stable, session.refreshToken);
    if (next.ok) {
      await save(next.session);
      return next.session.accessToken;
    }
    if (next.reason === "invalid") await save(null);
    return null;
  };
  return { session, booting, error, login, logout, token };
};

export const LoginForm = ({ locale, auth }: { locale: Locale; auth: Auth }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const input = {
    borderWidth: 1,
    borderColor: "#B7AB97",
    borderRadius: 10,
    padding: 10,
    minHeight: 48,
    textAlign: locale === "ar" ? ("right" as const) : ("left" as const),
  };
  return (
    <Card style={{ gap: 10 }}>
      <Txt locale={locale} size={18} bold serif>
        {t(locale, "auth.login.title")}
      </Txt>
      {auth.error ? (
        <Txt locale={locale} color="#A52D32">
          {t(
            locale,
            auth.error === "invalid"
              ? "auth.error.invalid"
              : auth.error === "logout"
                ? "auth.error.logout"
                : "auth.error.unavailable",
          )}
        </Txt>
      ) : null}
      <TextInput
        accessibilityLabel={t(locale, "auth.field.email")}
        placeholder={t(locale, "auth.field.email")}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        style={input}
      />
      <TextInput
        accessibilityLabel={t(locale, "auth.field.password")}
        placeholder={t(locale, "auth.field.password")}
        secureTextEntry
        autoComplete="current-password"
        value={password}
        onChangeText={setPassword}
        style={input}
      />
      <View>
        <PrimaryButton
          locale={locale}
          label={t(locale, "auth.login.submit")}
          onPress={() => {
            void auth.login(email, password);
            setPassword("");
          }}
        />
      </View>
    </Card>
  );
};
