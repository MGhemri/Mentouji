import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { cartSetItem, fetchMyRoles, navigationFor, type ProductSummary } from "@mentouji/domain";
import { otherLocale, t } from "@mentouji/i18n";
import {
  AppRoot,
  DemoBanner,
  Page,
  SoonNote,
  TabBar,
  TopBar,
  Txt,
  accent,
  useMentoujiFonts,
  usePersistedLocale,
  useSession,
  type Experience,
  type IconName,
} from "@mentouji/ui-native";
import { CFG, DEMO } from "./data";
import { Cart, Orders, Profile } from "./screens/account";
import { BusinessHome, BusinessSoon } from "./screens/business";
import { ProductDetail } from "./screens/detail";
import { Explore } from "./screens/explore";
import { PublicHome } from "./screens/public";

const LOGOS = {
  public: require("./assets/brand/logo-public.png"),
  business: require("./assets/brand/logo-business.png"),
};
const ICONS: Record<Experience, Record<string, IconName>> = {
  public: { home: "home", explore: "search", cart: "cart", orders: "bag", profile: "user" },
  business: { home: "home", explore: "search", quotes: "file", orders: "bag", account: "building" },
  pro: {},
};
type Space = "public" | "business";

/**
 * Application acheteur unique : espace Particulier (vert) et, une fois l'entreprise validée, espace Entreprise (bleu).
 * Aucune règle métier côté appli : droits, audiences, stock et panier sont décidés par le serveur (RLS / RPC).
 * Variante future « Mentouji Business » : même code, EXPO_PUBLIC_START_SPACE=business (non publiée).
 */
export default function App() {
  const fontsReady = useMentoujiFonts();
  const { locale, setLocale, ready: localeReady } = usePersistedLocale();
  const auth = useSession(CFG, "mentouji.session");
  const [space, setSpace] = useState<Space>(
    process.env.EXPO_PUBLIC_START_SPACE === "business" ? "business" : "public",
  );
  const [tab, setTab] = useState("home");
  const [search, setSearch] = useState<{ q: string; origin?: string }>({ q: "" });
  const [detail, setDetail] = useState<ProductSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cartCount, setCartCount] = useState(0);
  const [roles, setRoles] = useState<string[]>([]);

  useEffect(() => {
    if (!CFG || !auth.session) return setRoles([]);
    void (async () => {
      const tok = await auth.token();
      if (tok) setRoles(await fetchMyRoles(CFG, tok, auth.session!.userId));
    })();
  }, [auth.session]);

  // Le sélecteur n'apparaît que pour un compte rattaché à une entreprise validée (en démonstration : toujours, données fictives).
  const hasBusiness = DEMO || roles.includes("BUSINESS_BUYER");
  const current: Space = hasBusiness ? space : "public";
  const experience: Experience = current;
  const items = navigationFor(experience);

  const go = (id: string) => {
    setDetail(null);
    setNotice(null);
    setTab(id);
  };
  const switchSpace = (s: Space) => {
    setSpace(s);
    setDetail(null);
    setNotice(null);
    setTab("home");
  };
  const openSearch = (q: string, origin?: string) => {
    setSearch({ q, origin });
    go("explore");
  };
  const add = async (p: ProductSummary) => {
    if (DEMO || !CFG || !p.skuId) return setNotice(t(locale, "common.demo"));
    const tok = await auth.token();
    if (!tok) return setNotice(t(locale, "product.signin"));
    const r = await cartSetItem(CFG, tok, p.skuId, 1);
    if (r.ok) {
      setCartCount((n) => n + 1);
      setNotice(t(locale, "product.added"));
    } else setNotice(t(locale, r.reason === "auth" ? "product.signin" : "product.refused"));
  };

  if (!fontsReady || !localeReady) return <View style={{ flex: 1 }} />;

  const body = () => {
    if (detail)
      return (
        <ProductDetail
          locale={locale}
          product={detail}
          experience={experience}
          onAdd={(p) => void add(p)}
          getToken={auth.token}
          signedIn={Boolean(auth.session)}
        />
      );
    if (current === "public") {
      if (tab === "home")
        return (
          <PublicHome
            locale={locale}
            onSearch={openSearch}
            onAdd={(p) => void add(p)}
            onOpen={setDetail}
          />
        );
      if (tab === "explore")
        return (
          <Explore
            key={`${search.q}|${search.origin ?? ""}`}
            locale={locale}
            experience="public"
            initialQuery={search.q}
            initialOrigin={search.origin}
            onAdd={(p) => void add(p)}
            onOpen={setDetail}
          />
        );
      if (tab === "cart")
        return <Cart locale={locale} auth={auth} demo={DEMO} />;
      if (tab === "orders") return <Orders locale={locale} auth={auth} demo={DEMO} />;
    } else {
      if (tab === "home") return <BusinessHome locale={locale} onSearch={openSearch} onTab={go} />;
      if (tab === "explore")
        return (
          <Explore
            key={`${search.q}|b`}
            locale={locale}
            experience="business"
            initialQuery={search.q}
            onAdd={(p) => void add(p)}
            onOpen={setDetail}
          />
        );
      if (tab === "quotes")
        return (
          <BusinessSoon
            locale={locale}
            title={t(locale, "biz.quotes.title")}
            body={t(locale, "biz.quotes.body")}
          />
        );
      if (tab === "orders")
        return (
          <BusinessSoon
            locale={locale}
            title={t(locale, "nav.business.orders")}
            body={t(locale, "biz.soon.note")}
          />
        );
    }
    return (
      <Profile
        locale={locale}
        auth={auth}
        demo={DEMO}
        onLocale={() => setLocale(otherLocale(locale))}
        hasBusiness={hasBusiness}
        inBusiness={current === "business"}
        onSpace={switchSpace}
      />
    );
  };

  return (
    <AppRoot locale={locale}>
      <StatusBar style="dark" />
      <Page
        header={
          <>
            <TopBar
              locale={locale}
              logo={LOGOS[current]}
              logoLabel={t(locale, "brand.logo.alt")}
              onMenu={() => go(items[items.length - 1]!.id)}
              onBell={() => setNotice(t(locale, "common.soon"))}
              onCart={current === "public" ? () => go("cart") : undefined}
              cartCount={cartCount}
              onBack={detail ? () => setDetail(null) : undefined}
            />
            {hasBusiness ? (
              <SpaceSwitch locale={locale} space={current} onChange={switchSpace} />
            ) : null}
          </>
        }
      >
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
        >
          {DEMO ? <DemoBanner locale={locale} /> : null}
          {notice ? <SoonNote locale={locale} text={notice} /> : null}
          {body()}
        </ScrollView>
        <TabBar
          items={items}
          icons={ICONS[experience]}
          activeId={tab}
          onSelect={go}
          locale={locale}
          experience={experience}
        />
      </Page>
    </AppRoot>
  );
}

const SpaceSwitch = ({
  locale,
  space,
  onChange,
}: {
  locale: ReturnType<typeof usePersistedLocale>["locale"];
  space: Space;
  onChange: (s: Space) => void;
}) => (
  <View
    accessibilityRole="tablist"
    style={{
      flexDirection: "row",
      marginHorizontal: 16,
      marginBottom: 4,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: "#E4D9C4",
      backgroundColor: "#FFFFFF",
      padding: 3,
    }}
  >
    {(["public", "business"] as const).map((s) => (
      <Pressable
        key={s}
        accessibilityRole="tab"
        accessibilityState={{ selected: space === s }}
        onPress={() => onChange(s)}
        style={{
          flex: 1,
          minHeight: 40,
          borderRadius: 9,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: space === s ? accent(s) : "transparent",
        }}
      >
        <Txt locale={locale} size={13} bold color={space === s ? "#FFFFFF" : "#596047"}>
          {t(locale, s === "public" ? "space.individual" : "space.business")}
        </Txt>
      </Pressable>
    ))}
  </View>
);
