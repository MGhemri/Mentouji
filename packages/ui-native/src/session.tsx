import { useCallback, useEffect, useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { refreshSession, signInWithPassword, type Session } from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { PrimaryButton } from "./index";
import { Card, Txt } from "./kit";

type Cfg = { url: string; anonKey: string } | null;

// Limite connue : AsyncStorage n'est pas chiffré ; migrer vers un coffre sécurisé (Keychain/Keystore) avant la publication.
const read = async (key: string): Promise<Session | null> => {
  try {
    const raw = await AsyncStorage.getItem(key);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s && typeof s.refreshToken === "string" ? s : null;
  } catch {
    return null;
  }
};

export type Auth = {
  session: Session | null;
  booting: boolean;
  error: "invalid" | "offline" | "unavailable" | null;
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
  const stable = useMemo(() => cfg, [cfg?.url, cfg?.anonKey]);
  const save = useCallback(
    async (s: Session | null) => {
      setSession(s);
      if (s) await AsyncStorage.setItem(storageKey, JSON.stringify(s));
      else await AsyncStorage.removeItem(storageKey);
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
          {t(locale, auth.error === "invalid" ? "auth.error.invalid" : "auth.error.unavailable")}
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
