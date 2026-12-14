import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { tokens } from "@mentouji/design-tokens";
import type { NavItem, ViewState } from "@mentouji/domain";
import {
  DEFAULT_LOCALE,
  type Locale,
  type MessageKey,
  direction,
  isLocale,
  t,
} from "@mentouji/i18n";

import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFonts } from "expo-font";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { Lora_700Bold } from "@expo-google-fonts/lora/700Bold";
import { NotoSansArabic_400Regular } from "@expo-google-fonts/noto-sans-arabic/400Regular";
import { NotoSansArabic_700Bold } from "@expo-google-fonts/noto-sans-arabic/700Bold";

const c = tokens.color;

/** Charge les polices auto-hébergées (OFL-1.1, empaquetées avec l'app). Retourne true quand elles sont prêtes. */
export const useMentoujiFonts = (): boolean => {
  const [loaded, error] = useFonts({
    Inter_400Regular,
    Inter_700Bold,
    Lora_700Bold,
    NotoSansArabic_400Regular,
    NotoSansArabic_700Bold,
  });
  return loaded || error != null; // en cas d'échec, repli sur la police système plutôt que bloquer l'app
};

const font = (locale: Locale, bold = false): string =>
  locale === "ar"
    ? bold
      ? "NotoSansArabic_700Bold"
      : "NotoSansArabic_400Regular"
    : bold
      ? "Inter_700Bold"
      : "Inter_400Regular";

/** Racine d'écran : `direction` pilote le miroir RTL des mises en page (sans redémarrage). */
export const Screen = ({ locale, children }: { locale: Locale; children: ReactNode }) => (
  <View style={{ flex: 1, backgroundColor: c.brand.cream, direction: direction(locale) }}>
    <ScrollView contentContainerStyle={{ padding: tokens.space[4], gap: tokens.space[4] }}>
      {children}
    </ScrollView>
  </View>
);

export const AppText = ({
  locale,
  children,
  size = tokens.font.size.body,
  bold = false,
}: {
  locale: Locale;
  children: ReactNode;
  size?: number;
  bold?: boolean;
}) => (
  <Text
    style={{
      color: c.brand.charcoal,
      fontSize: size,
      fontWeight: bold ? "700" : "400",
      lineHeight:
        size * (locale === "ar" ? tokens.font.lineHeight.arabic : tokens.font.lineHeight.body),
      writingDirection: direction(locale),
      textAlign: "auto",
      fontFamily: font(locale, bold),
    }}
  >
    {children}
  </Text>
);

export const PrimaryButton = ({
  label,
  onPress,
  locale,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  locale: Locale;
  disabled?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled }}
    disabled={disabled}
    onPress={onPress}
    style={{
      opacity: disabled ? 0.5 : 1,
      minHeight: tokens.touchTarget,
      minWidth: tokens.touchTarget,
      borderRadius: tokens.radius.medium,
      backgroundColor: c.brand.olive,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: tokens.space[6],
    }}
  >
    <Text
      style={{
        color: c.semantic.onPrimary,
        fontWeight: "600",
        fontSize: tokens.font.size.body,
        fontFamily: font(locale),
      }}
    >
      {label}
    </Text>
  </Pressable>
);

const STATE_COLOR: Record<ViewState, string> = {
  loading: c.semantic.info,
  empty: c.brand.sand,
  error: c.semantic.danger,
  offline: c.semantic.warning,
  forbidden: c.semantic.danger,
  ready: c.semantic.success,
};
const STATE_ICON: Record<ViewState, string> = {
  loading: "⏳",
  empty: "∅",
  error: "⚠",
  offline: "⛔",
  forbidden: "🔒",
  ready: "✓",
};

/** États obligatoires : texte + icône + couleur (jamais la couleur seule). */
export const StateCard = ({
  state,
  locale,
  onRetry,
}: {
  state: ViewState;
  locale: Locale;
  onRetry?: () => void;
}) => (
  <View
    accessible
    accessibilityRole={state === "error" || state === "forbidden" ? "alert" : undefined}
    accessibilityState={{ busy: state === "loading" }}
    style={{
      gap: tokens.space[2],
      padding: tokens.space[4],
      backgroundColor: c.semantic.surface,
      borderRadius: tokens.radius.large,
      borderStartWidth: 6,
      borderStartColor: STATE_COLOR[state],
      borderWidth: 1,
      borderColor: c.semantic.border,
    }}
  >
    <AppText
      locale={locale}
      size={tokens.font.size.subtitle}
      bold
    >{`${STATE_ICON[state]}  ${t(locale, `state.${state}.title` as MessageKey)}`}</AppText>
    <AppText locale={locale}>{t(locale, `state.${state}.body` as MessageKey)}</AppText>
    {(state === "error" || state === "offline") && onRetry ? (
      <PrimaryButton locale={locale} label={t(locale, "action.retry")} onPress={onRetry} />
    ) : null}
  </View>
);

/** Navigation basse (5 entrées maximum, cible 48). Indication d'interface; le serveur reste la barrière. */
export const BottomNav = ({
  items,
  activeId,
  onSelect,
  locale,
  experience,
}: {
  items: readonly NavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  locale: Locale;
  experience?: "public" | "pro" | "business" | "backoffice";
}) => (
  <View
    accessibilityRole="tablist"
    style={{
      flexDirection: "row",
      direction: direction(locale),
      backgroundColor: c.semantic.surface,
      borderTopWidth: 1,
      borderTopColor: c.semantic.border,
    }}
  >
    {items.map((item) => {
      const active = item.id === activeId;
      return (
        <Pressable
          key={item.id}
          accessibilityRole="tab"
          accessibilityState={{ selected: active }}
          onPress={() => onSelect(item.id)}
          style={{
            flex: 1,
            minHeight: tokens.touchTarget,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: active ? c.brand.olive : "transparent",
            // Accent d'expérience (vert / or / bleu) : repère décoratif sous l'onglet actif.
            borderBottomWidth: active && experience && experience !== "backoffice" ? 4 : 0,
            borderBottomColor:
              experience && experience !== "backoffice" ? c.experience[experience] : "transparent",
          }}
        >
          <Text
            style={{
              fontSize: tokens.font.size.small,
              fontWeight: active ? "700" : "400",
              color: active ? c.semantic.onPrimary : c.brand.charcoal,
              fontFamily: font(locale),
            }}
          >
            {t(locale, item.labelKey as MessageKey)}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

/** Bandeau obligatoire sur les écrans de démonstration : ces espaces ne sont PAS authentifiés. */
export const DemoBanner = ({ locale }: { locale: Locale }) => (
  <View
    accessibilityRole="alert"
    style={{
      padding: tokens.space[3],
      borderRadius: tokens.radius.medium,
      backgroundColor: c.brand.sand,
      borderWidth: 1,
      borderColor: c.semantic.warning,
    }}
  >
    <AppText locale={locale} size={tokens.font.size.small} bold>
      {t(locale, "demo.banner")}
    </AppText>
  </View>
);

const LOCALE_KEY = "mentouji.locale";

/** Langue persistée entre deux lancements (préférence non sensible). `ready` passe à true une fois la valeur lue. */
export const usePersistedLocale = (): {
  locale: Locale;
  setLocale: (l: Locale) => void;
  ready: boolean;
} => {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(LOCALE_KEY)
      .then((v) => {
        if (isLocale(v)) setLocaleState(v);
      })
      .catch(() => undefined) // lecture impossible : langue par défaut
      .finally(() => setReady(true));
  }, []);
  const setLocale = (l: Locale) => {
    setLocaleState(l);
    AsyncStorage.setItem(LOCALE_KEY, l).catch(() => undefined);
  };
  return { locale, setLocale, ready };
};

export * from "./kit";
export * from "./session";
export * from "./delete-account";
