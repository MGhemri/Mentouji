import { useEffect, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  DEMO_PRO,
  fetchMyStores,
  fetchProDashboard,
  navigationFor,
  type MyStore,
  type ProDashboard,
  type ViewState,
} from "@mentouji/domain";
import { otherLocale, t } from "@mentouji/i18n";
import {
  AppRoot,
  DemoBanner,
  LoginForm,
  Page,
  PrimaryButton,
  StateCard,
  TabBar,
  TopBar,
  Txt,
  useMentoujiFonts,
  usePersistedLocale,
  useSession,
  type IconName,
} from "@mentouji/ui-native";
import { CFG, DEMO, WEB_URL } from "./data";
import { Dashboard } from "./screens/dashboard";
import { ProDemo, ProFinance, ProOrders, ProProducts } from "./screens/lists";
import { ShopWizard } from "./screens/shop";

const LOGO = require("./assets/brand/logo-pro.png");
const ICONS: Record<string, IconName> = {
  home: "home",
  orders: "bag",
  products: "box",
  finance: "coins",
  profile: "user",
};

/** Application vendeur : tableau de bord et onglets sur le vrai backend (RLS : seulement le périmètre du compte). */
export default function App() {
  const fontsReady = useMentoujiFonts();
  const { locale, setLocale, ready: localeReady } = usePersistedLocale();
  const auth = useSession(CFG, "mentouji.pro.session");
  const [tab, setTab] = useState("home");
  const [stores, setStores] = useState<MyStore[]>([]);
  const [dash, setDash] = useState<ProDashboard | null>(DEMO ? DEMO_PRO : null);
  const [state, setState] = useState<ViewState>(DEMO ? "ready" : "loading");
  const [n, setN] = useState(0);
  const [shopOpen, setShopOpen] = useState(false);
  const items = navigationFor("pro");

  useEffect(() => {
    if (!CFG || !auth.session) return;
    void (async () => {
      setState("loading");
      const tok = await auth.token();
      if (!tok) return setState("forbidden");
      const [d, s] = await Promise.all([
        fetchProDashboard(CFG, tok),
        fetchMyStores(CFG, tok, auth.session!.userId),
      ]);
      setStores(s);
      setDash(d.data);
      setState(d.state);
    })();
  }, [auth.session, n]);

  if (!fontsReady || !localeReady || auth.booting) return <View style={{ flex: 1 }} />;
  const needLogin = !DEMO && !auth.session;
  const storeName = DEMO ? "Coopérative Olea Kabylie" : (stores[0]?.name ?? t(locale, "pro.role"));

  const body = () => {
    if (tab === "profile" && shopOpen && auth.session && !DEMO)
      return <ShopWizard locale={locale} auth={auth} stores={stores} />;
    if (tab === "profile")
      return (
        <View style={{ gap: 12 }}>
          <Txt locale={locale} size={22} bold serif>
            {t(locale, "nav.pro.profile")}
          </Txt>
          <PrimaryButton
            locale={locale}
            label={t(locale, "locale.switch")}
            onPress={() => setLocale(otherLocale(locale))}
          />
          {auth.session && !DEMO ? (
            <PrimaryButton
              locale={locale}
              label={t(locale, "shopm.open")}
              onPress={() => setShopOpen(true)}
            />
          ) : null}
          {WEB_URL ? (
            <PrimaryButton
              locale={locale}
              label={t(locale, "privacy.policy")}
              onPress={() =>
                void Linking.openURL(`${WEB_URL.replace(/\/$/, "")}/${locale}/confidentialite`)
              }
            />
          ) : null}
          {auth.session ? (
            <PrimaryButton
              locale={locale}
              label={t(locale, "auth.logout")}
              onPress={() => void auth.logout()}
            />
          ) : null}
        </View>
      );
    if (needLogin)
      return (
        <View style={{ gap: 12 }}>
          <Txt locale={locale}>{t(locale, "pro.signin")}</Txt>
          <LoginForm locale={locale} auth={auth} />
        </View>
      );
    if (tab === "orders")
      return DEMO ? (
        <ProDemo locale={locale} tab="orders" />
      ) : (
        <ProOrders locale={locale} auth={auth} />
      );
    if (tab === "products")
      return DEMO ? (
        <ProDemo locale={locale} tab="products" />
      ) : (
        <ProProducts locale={locale} auth={auth} stores={stores} />
      );
    if (tab === "finance")
      return DEMO ? (
        <ProDemo locale={locale} tab="finance" />
      ) : (
        <ProFinance locale={locale} auth={auth} />
      );
    if (state !== "ready" || !dash)
      return <StateCard state={state} locale={locale} onRetry={() => setN((x) => x + 1)} />;
    return <Dashboard locale={locale} data={dash} storeName={storeName} onTab={setTab} />;
  };

  return (
    <AppRoot locale={locale}>
      <StatusBar style="dark" />
      <Page
        header={
          <TopBar
            locale={locale}
            logo={LOGO}
            logoLabel={t(locale, "brand.logo.alt")}
            onMenu={() => setTab("profile")}
            onBell={() => setTab("orders")}
          />
        }
      >
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
        >
          {DEMO ? <DemoBanner locale={locale} /> : null}
          {body()}
        </ScrollView>
        <TabBar
          items={items}
          icons={ICONS}
          activeId={tab}
          onSelect={(id) => {
            setShopOpen(false);
            setTab(id);
          }}
          locale={locale}
          experience="pro"
        />
      </Page>
    </AppRoot>
  );
}
