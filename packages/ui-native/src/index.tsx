import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { tokens } from "@mentouji/design-tokens";
import type { NavItem, ViewState } from "@mentouji/domain";
import { type Locale, type MessageKey, direction, t } from "@mentouji/i18n";

const c = tokens.color;
const font = (locale: Locale) => (locale === "ar" ? tokens.font.arabic : tokens.font.body);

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
      fontFamily: font(locale),
    }}
  >
    {children}
  </Text>
);

export const PrimaryButton = ({
  label,
  onPress,
  locale,
}: {
  label: string;
  onPress: () => void;
  locale: Locale;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={{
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
}: {
  items: readonly NavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  locale: Locale;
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
