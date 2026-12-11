import { useCallback, useEffect, useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  fetchMyOrders,
  formatDinar,
  refreshSession,
  signInWithPassword,
  toCentimes,
  type OrdersResult,
  type Session,
  type ViewState,
} from "@mentouji/domain";
import type { Locale } from "@mentouji/i18n";
import { intlLocale, t } from "@mentouji/i18n";
import { AppText, PrimaryButton, StateCard } from "@mentouji/ui-native";

const KEY = "mentouji.pro.session";
// Limite connue : AsyncStorage n'est pas chiffré ; migrer vers un coffre sécurisé (Keychain/Keystore) avant la publication.
const save = (s: Session | null) =>
  s ? AsyncStorage.setItem(KEY, JSON.stringify(s)) : AsyncStorage.removeItem(KEY);

const readStored = async (): Promise<Session | null> => {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s && typeof s.refreshToken === "string" ? s : null;
  } catch {
    return null;
  }
};

/** Connexion et commandes de la boutique du vendeur sur le vrai backend (clé publique ; la RLS ne renvoie que les commandes de ses boutiques). Rendu seulement si l'environnement le fournit. */
export const Account = ({
  locale,
  url,
  anonKey,
}: {
  locale: Locale;
  url: string;
  anonKey: string;
}) => {
  const cfg = useMemo(() => ({ url, anonKey }), [url, anonKey]);
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<"invalid" | "offline" | "unavailable" | null>(null);
  const [orders, setOrders] = useState<OrdersResult>({ state: "empty", items: [] });
  const [state, setState] = useState<ViewState>("loading");

  const loadOrders = useCallback(
    async (s: Session) => {
      setState("loading");
      let r = await fetchMyOrders(cfg, s.accessToken);
      if (r.state === "forbidden") {
        // Jeton expiré : une seule tentative de renouvellement, sinon retour à la connexion.
        const next = await refreshSession(cfg, s.refreshToken);
        if (next.ok) {
          await save(next.session);
          setSession(next.session);
          r = await fetchMyOrders(cfg, next.session.accessToken);
        } else if (next.reason === "invalid") {
          await save(null);
          setSession(null);
          return;
        }
      }
      setOrders(r);
      setState(r.state === "forbidden" ? "forbidden" : r.state);
    },
    [cfg],
  );

  useEffect(() => {
    void (async () => {
      const stored = await readStored();
      if (stored) {
        setSession(stored);
        await loadOrders(stored);
      }
      setBooting(false);
    })();
  }, [loadOrders]);

  const login = async () => {
    setError(null);
    const r = await signInWithPassword(cfg, { email: email.trim(), password });
    if (!r.ok) return setError(r.reason);
    setPassword("");
    await save(r.session);
    setSession(r.session);
    await loadOrders(r.session);
  };
  const logout = async () => {
    await save(null);
    setSession(null);
    setOrders({ state: "empty", items: [] });
  };

  if (booting) return <StateCard state="loading" locale={locale} onRetry={() => undefined} />;
  const input = {
    borderWidth: 1,
    borderColor: "#8a8a8a",
    borderRadius: 8,
    padding: 10,
    textAlign: locale === "ar" ? ("right" as const) : ("left" as const),
  };
  if (!session)
    return (
      <View style={{ gap: 8 }}>
        <AppText locale={locale} size={20} bold>
          {t(locale, "auth.login.title")}
        </AppText>
        {error ? (
          <AppText locale={locale}>
            {t(locale, error === "invalid" ? "auth.error.invalid" : "auth.error.unavailable")}
          </AppText>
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
        <PrimaryButton
          locale={locale}
          label={t(locale, "auth.login.submit")}
          onPress={() => void login()}
        />
      </View>
    );
  return (
    <View style={{ gap: 8 }}>
      <AppText locale={locale} size={20} bold>
        {t(locale, "seller.orders.title")}
      </AppText>
      {orders.state === "ready" && state === "ready" ? (
        orders.items.map((o) => (
          <AppText key={o.id} locale={locale}>
            {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(o.created_at))} —{" "}
            {formatDinar(toCentimes(String(o.total_cents)), intlLocale(locale))} —{" "}
            {t(locale, `orders.status.${o.status}` as never)}
          </AppText>
        ))
      ) : (
        <StateCard state={state} locale={locale} onRetry={() => void loadOrders(session)} />
      )}
      <PrimaryButton
        locale={locale}
        label={t(locale, "auth.logout")}
        onPress={() => void logout()}
      />
    </View>
  );
};
