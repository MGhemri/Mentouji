import { useState } from "react";
import { Image, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { Account } from "./Account";
import { Catalogue } from "./Catalogue";
import { type Experience, VIEW_STATES, navigationFor, type ViewState } from "@mentouji/domain";
import { otherLocale, t } from "@mentouji/i18n";
import {
  AppText,
  BottomNav,
  DemoBanner,
  PrimaryButton,
  Screen,
  StateCard,
  useMentoujiFonts,
  usePersistedLocale,
} from "@mentouji/ui-native";

const API_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const API_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const EXPERIENCES: Experience[] = "public,business".split(",") as Experience[];
const LOGOS: Record<string, number> = {
  public: require("./assets/brand/logo-public.png"),
  business: require("./assets/brand/logo-business.png"),
};

/** Squelette : navigation par expérience, états et FR/AR RTL. Données fictives; aucune règle métier côté client. */
export default function App() {
  const fontsReady = useMentoujiFonts();
  const { locale, setLocale, ready: localeReady } = usePersistedLocale();
  const [experience, setExperience] = useState<Experience>(EXPERIENCES[0]!);
  const items = navigationFor(experience);
  const [tab, setTab] = useState<string>(items[0]!.id);
  const [state, setState] = useState<ViewState>("ready");
  const select = (id: string) => {
    setTab(id);
    setState("ready");
  };
  const logo = LOGOS[experience];
  if (!fontsReady || !localeReady) return <View style={{ flex: 1 }} />;
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <Screen locale={locale}>
        <DemoBanner locale={locale} />
        {logo ? (
          <Image
            source={logo}
            accessibilityLabel={t(locale, "brand.logo.alt")}
            style={{ width: 200, height: 86, resizeMode: "contain" }}
          />
        ) : null}
        <PrimaryButton
          locale={locale}
          label={t(locale, "locale.switch")}
          onPress={() => setLocale(otherLocale(locale))}
        />
        {EXPERIENCES.length > 1
          ? EXPERIENCES.map((e) => (
              <PrimaryButton
                key={e}
                locale={locale}
                label={t(locale, `experience.${e}`)}
                onPress={() => {
                  setExperience(e);
                  setTab(navigationFor(e)[0]!.id);
                }}
              />
            ))
          : null}
        <AppText locale={locale} size={24} bold>
          {t(locale, "skeleton.page.title")}
        </AppText>
        <AppText locale={locale}>{t(locale, "skeleton.page.body")}</AppText>
        {VIEW_STATES.map((s) => (
          <PrimaryButton key={s} locale={locale} label={s} onPress={() => setState(s)} />
        ))}
        <StateCard state={state} locale={locale} onRetry={() => setState("loading")} />
        {API_URL && API_KEY ? <Catalogue locale={locale} url={API_URL} anonKey={API_KEY} /> : null}
        {API_URL && API_KEY ? <Account locale={locale} url={API_URL} anonKey={API_KEY} /> : null}
      </Screen>
      <BottomNav
        items={items}
        activeId={tab}
        onSelect={select}
        locale={locale}
        experience={experience}
      />
    </View>
  );
}
