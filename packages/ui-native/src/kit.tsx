import type { ReactNode } from "react";
import {
  Image,
  Pressable,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ImageSourcePropType,
  type ViewStyle,
} from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { tokens } from "@mentouji/design-tokens";
import type { NavItem } from "@mentouji/domain";
import { type Locale, type MessageKey, direction, t } from "@mentouji/i18n";

/** Kit des écrans mobiles, d'après les planches validées (design/references) : crème, olive, terre cuite, cartes arrondies, icônes linéaires. */
const c = tokens.color;
export type Experience = "public" | "pro" | "business";
export const accent = (e: Experience): string => c.experience[e];
export const TEXT_MUTED = c.semantic.muted;
export const CARD_BORDER = "#E4D9C4";

const fontFor = (locale: Locale, bold: boolean, serif: boolean): string =>
  locale === "ar"
    ? bold
      ? "NotoSansArabic_700Bold"
      : "NotoSansArabic_400Regular"
    : serif
      ? "Lora_700Bold"
      : bold
        ? "Inter_700Bold"
        : "Inter_400Regular";

/** Texte : taille, graisse, couleur ; la police suit la langue (arabe : Noto Sans Arabic) et reste agrandissable. */
export const Txt = ({
  locale,
  children,
  size = 14,
  bold = false,
  serif = false,
  color = c.brand.charcoal,
  lines,
  align,
}: {
  locale: Locale;
  children: ReactNode;
  size?: number;
  bold?: boolean;
  serif?: boolean;
  color?: string;
  lines?: number;
  align?: "auto" | "center";
}) => (
  <Text
    numberOfLines={lines}
    style={{
      color,
      fontSize: size,
      lineHeight: size * (locale === "ar" ? 1.7 : 1.35),
      fontFamily: fontFor(locale, bold, serif),
      writingDirection: direction(locale),
      textAlign: align ?? "auto",
      flexShrink: 1,
    }}
  >
    {children}
  </Text>
);

const ICONS = {
  menu: "M3 6h18M3 12h18M3 18h18",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3",
  bell: "M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0",
  cart: "M9 20a1 1 0 100 2 1 1 0 000-2zM20 20a1 1 0 100 2 1 1 0 000-2zM1 1h4l2.7 13.4a2 2 0 002 1.6h9.7a2 2 0 002-1.6L23 6H6",
  home: "M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-7H9v7H4a1 1 0 01-1-1z",
  heart:
    "M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 00-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 000-7.8z",
  bag: "M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4zM3 6h18M16 10a4 4 0 01-8 0",
  user: "M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 3a4 4 0 100 8 4 4 0 000-8z",
  box: "M21 16V8a2 2 0 00-1-1.7l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.7l7 4a2 2 0 002 0l7-4a2 2 0 001-1.7zM3.3 7L12 12l8.7-5M12 22V12",
  chart: "M18 20V10M12 20V4M6 20v-6",
  plus: "M12 5v14M5 12h14",
  right: "M9 18l6-6-6-6",
  left: "M15 18l-6-6 6-6",
  down: "M6 9l6 6 6-6",
  pin: "M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0zM12 7a3 3 0 100 6 3 3 0 000-6z",
  check: "M20 6L9 17l-5-5",
  truck:
    "M1 3h15v13H1zM16 8h4l3 3v5h-7zM5.5 16a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM18.5 16a2.5 2.5 0 100 5 2.5 2.5 0 000-5z",
  file: "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8",
  building: "M3 21h18M5 21V3h14v18M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2",
  repeat: "M17 1l4 4-4 4M3 11V9a4 4 0 014-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 01-4 4H3",
  tag: "M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L2 12V2h10l8.6 8.6a2 2 0 010 2.8zM7 5a2 2 0 100 4 2 2 0 000-4z",
  store: "M3 9l1-5h16l1 5M3 9a3 3 0 006 0 3 3 0 006 0 3 3 0 006 0M5 12v9h14v-9",
  coins:
    "M12 3c4.4 0 8 1.1 8 2.5S16.4 8 12 8 4 6.9 4 5.5 7.6 3 12 3zM4 5.5v13C4 19.9 7.6 21 12 21s8-1.1 8-2.5v-13M4 12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5",
  alert:
    "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
} as const;
export type IconName = keyof typeof ICONS;

export const Icon = ({
  name,
  size = 22,
  color = c.brand.charcoal,
  flip = false,
}: {
  name: IconName;
  size?: number;
  color?: string;
  /** Miroir horizontal (chevrons en RTL). */
  flip?: boolean;
}) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={flip ? { transform: [{ scaleX: -1 }] } : undefined}
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
  >
    <Path d={ICONS[name]} />
  </Svg>
);

/** Racine d'application : zones sûres (encoche, barres système) fournies à tous les écrans. */
export const AppRoot = ({ locale, children }: { locale: Locale; children: ReactNode }) => (
  <SafeAreaProvider>
    <View style={{ flex: 1, backgroundColor: c.brand.cream, direction: direction(locale) }}>
      {children}
    </View>
  </SafeAreaProvider>
);

/** Page : marge haute = barre d'état, contenu défilant ; les onglets gèrent la marge basse. */
export const Page = ({ children, header }: { children: ReactNode; header?: ReactNode }) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      {header}
      {children}
    </View>
  );
};

export const Card = ({
  children,
  style,
  onPress,
  label,
}: {
  children: ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  label?: string;
}) => {
  const base: ViewStyle = {
    backgroundColor: c.semantic.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    padding: 12,
    ...style,
  };
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={base}>
      {children}
    </Pressable>
  ) : (
    <View style={base}>{children}</View>
  );
};

/** Barre haute : menu, logo officiel de l'univers, alertes et panier (planches). */
export const TopBar = ({
  logo,
  logoLabel,
  locale,
  onMenu,
  onBell,
  onCart,
  cartCount = 0,
  onBack,
}: {
  logo: ImageSourcePropType;
  logoLabel: string;
  locale: Locale;
  onMenu?: () => void;
  onBell?: () => void;
  onCart?: () => void;
  cartCount?: number;
  onBack?: () => void;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 8,
      gap: 8,
    }}
  >
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(locale, onBack ? "common.back" : "common.menu")}
      onPress={onBack ?? onMenu}
      style={{ minWidth: 44, minHeight: 44, justifyContent: "center" }}
    >
      <Icon name={onBack ? "left" : "menu"} flip={Boolean(onBack) && locale === "ar"} />
    </Pressable>
    <Image
      source={logo}
      accessibilityLabel={logoLabel}
      style={{ flex: 1, height: 44, resizeMode: "contain" }}
    />
    <View style={{ flexDirection: "row", gap: 4 }}>
      {onBell ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(locale, "common.notifications")}
          onPress={onBell}
          style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="bell" />
        </Pressable>
      ) : null}
      {onCart ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(locale, "nav.public.cart")}
          onPress={onCart}
          style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="cart" />
          {cartCount > 0 ? (
            <View
              style={{
                position: "absolute",
                top: 6,
                end: 4,
                minWidth: 16,
                height: 16,
                borderRadius: 8,
                backgroundColor: c.brand.terracotta,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: "#fff", fontSize: 10, fontWeight: "700" }}>{cartCount}</Text>
            </View>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  </View>
);

export const SearchBox = ({
  placeholder,
  locale,
  value,
  onChange,
  onSubmit,
}: {
  placeholder: string;
  locale: Locale;
  value?: string;
  onChange?: (v: string) => void;
  onSubmit?: () => void;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: c.semantic.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: CARD_BORDER,
      paddingHorizontal: 12,
      minHeight: 48,
    }}
  >
    <Icon name="search" size={20} color={TEXT_MUTED} />
    <TextInput
      accessibilityLabel={placeholder}
      placeholder={placeholder}
      placeholderTextColor={TEXT_MUTED}
      value={value}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      returnKeyType="search"
      style={{
        flex: 1,
        minHeight: 44,
        fontSize: 15,
        color: c.brand.charcoal,
        textAlign: direction(locale) === "rtl" ? "right" : "left",
        fontFamily: fontFor(locale, false, false),
      }}
    />
  </View>
);

export const SectionHeader = ({
  title,
  action,
  onAction,
  locale,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  locale: Locale;
}) => (
  <View
    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}
  >
    <Txt locale={locale} size={18} bold serif>
      {title}
    </Txt>
    {action ? (
      <Pressable
        accessibilityRole="button"
        onPress={onAction}
        style={{ flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 }}
      >
        <Txt locale={locale} size={13} color={TEXT_MUTED}>
          {action}
        </Txt>
        <Icon name="right" size={14} color={TEXT_MUTED} flip={locale === "ar"} />
      </Pressable>
    ) : null}
  </View>
);

/** Illustration paysagère (soleil, collines, village) dessinée en vectoriel dans les couleurs de la marque : remplace la photo du bandeau tant que la photographie n'est pas fournie. */
export const Landscape = ({ height = 150 }: { height?: number }) => (
  <Svg width="100%" height={height} viewBox="0 0 320 150" preserveAspectRatio="xMidYMid slice">
    <Defs>
      <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#F3D9A8" />
        <Stop offset="1" stopColor="#FAF4E8" />
      </LinearGradient>
    </Defs>
    <Rect width="320" height="150" fill="url(#sky)" />
    <Circle cx="272" cy="40" r="18" fill="#D99532" />
    <Path
      d="M0 100 L70 55 L120 90 L170 45 L240 95 L320 60 L320 150 L0 150Z"
      fill="#B9835A"
      opacity={0.75}
    />
    <Path
      d="M0 118 C60 92 110 108 170 100 C230 92 280 110 320 98 L320 150 L0 150Z"
      fill="#6E8B3D"
    />
    <Path
      d="M0 134 C80 116 150 140 230 124 C270 118 300 126 320 122 L320 150 L0 150Z"
      fill="#3D4C24"
    />
    <Rect x="200" y="86" width="14" height="14" fill="#C97B4A" />
    <Rect x="218" y="80" width="12" height="20" fill="#D49060" />
    <Rect x="234" y="88" width="16" height="12" fill="#C97B4A" />
    <Rect x="254" y="82" width="12" height="18" fill="#D49060" />
  </Svg>
);

export const Hero = ({
  title,
  subtitle,
  cta,
  onCta,
  locale,
  tone = "olive",
}: {
  title: string;
  subtitle?: string;
  cta: string;
  onCta: () => void;
  locale: Locale;
  tone?: "olive" | "blue";
}) => {
  // Bannière compacte sur petit écran (hauteur < 700 dp) pour laisser la place au contenu.
  const compact = useWindowDimensions().height < 700;
  return (
    <View
      style={{
        borderRadius: 18,
        overflow: "hidden",
        backgroundColor: tone === "blue" ? "#0B4F6E" : c.brand.olive,
      }}
    >
      <View style={{ position: "absolute", inset: 0, opacity: 0.55 }}>
        <Landscape height={190} />
      </View>
      <View
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: tone === "blue" ? "#0B4F6E" : c.brand.olive,
          opacity: 0.35,
        }}
      />
      <View
        style={{ padding: 16, gap: 8, minHeight: compact ? 110 : 150, justifyContent: "center" }}
      >
        <Txt locale={locale} size={compact ? 20 : 24} bold serif color="#FFFFFF">
          {title}
        </Txt>
        {subtitle ? (
          <Txt locale={locale} size={13} color="#FFFFFF">
            {subtitle}
          </Txt>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={onCta}
          style={{
            alignSelf: "flex-start",
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            minHeight: 44,
            paddingHorizontal: 16,
            borderRadius: 10,
            backgroundColor: c.brand.terracotta,
          }}
        >
          <Txt locale={locale} size={14} bold color="#FFFFFF">
            {cta}
          </Txt>
          <Icon name="right" size={16} color="#FFFFFF" flip={locale === "ar"} />
        </Pressable>
      </View>
    </View>
  );
};

const glyphFor = (name: string): string => {
  const n = name.toLowerCase();
  if (/huile|زيت|olive/.test(n)) return "🫒";
  if (/miel|عسل/.test(n)) return "🍯";
  if (/datte|دقلة|تمر/.test(n)) return "🌴";
  if (/pot|céram|artisan|فخار|إناء/.test(n)) return "🏺";
  if (/épice|condiment|توابل/.test(n)) return "🌶️";
  return "🌿";
};

/** Visuel provisoire (pastille colorée + pictogramme) tant que les photos produit ne sont pas fournies. */
export const Illustration = ({
  name,
  size = 64,
  tint = "#F1E6CF",
}: {
  name: string;
  size?: number;
  tint?: string;
}) => (
  <View
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    style={{
      width: size,
      height: size,
      borderRadius: 14,
      backgroundColor: tint,
      alignItems: "center",
      justifyContent: "center",
    }}
  >
    <Text style={{ fontSize: size * 0.5 }}>{glyphFor(name)}</Text>
  </View>
);

export const CategoryTile = ({
  label,
  glyphName,
  locale,
  onPress,
  tint,
}: {
  label: string;
  glyphName: string;
  locale: Locale;
  onPress: () => void;
  tint?: string;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={{
      flex: 1,
      minWidth: 72,
      alignItems: "center",
      gap: 6,
      backgroundColor: c.semantic.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: CARD_BORDER,
      padding: 8,
    }}
  >
    <Illustration name={glyphName} size={56} tint={tint} />
    <Txt locale={locale} size={12} align="center">
      {label}
    </Txt>
  </Pressable>
);

export const RegionTile = ({
  label,
  hint,
  locale,
  onPress,
  tint,
}: {
  label: string;
  hint?: string;
  locale: Locale;
  onPress: () => void;
  tint: string;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={{
      flex: 1,
      minWidth: 96,
      minHeight: 76,
      borderRadius: 14,
      backgroundColor: tint,
      padding: 10,
      justifyContent: "flex-end",
      gap: 2,
    }}
  >
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name="pin" size={14} color="#FFFFFF" />
      <Txt locale={locale} size={13} bold color="#FFFFFF">
        {label}
      </Txt>
    </View>
    {hint ? (
      <Txt locale={locale} size={11} color="#FFFFFF">
        {hint}
      </Txt>
    ) : null}
  </Pressable>
);

export const ProductTile = ({
  name,
  origin,
  price,
  locale,
  accentColor,
  onOpen,
  onAdd,
  addLabel,
}: {
  name: string;
  origin?: string | null;
  price: string | null;
  locale: Locale;
  accentColor: string;
  onOpen: () => void;
  onAdd: () => void;
  addLabel: string;
}) => (
  <Card style={{ flex: 1, minWidth: 140, padding: 8, gap: 6 }}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onOpen}
      style={{ gap: 6 }}
    >
      <View style={{ alignItems: "center" }}>
        <Illustration name={name} size={96} tint="#F4E9D2" />
      </View>
      <Txt locale={locale} size={14} bold lines={2}>
        {name}
      </Txt>
      {origin ? (
        <Txt locale={locale} size={12} color={TEXT_MUTED} lines={1}>
          {origin}
        </Txt>
      ) : null}
    </Pressable>
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 6,
      }}
    >
      <Txt locale={locale} size={15} bold color={c.brand.charcoal}>
        {price ?? "—"}
      </Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={addLabel}
        onPress={onAdd}
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          backgroundColor: accentColor,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="cart" size={20} color="#FFFFFF" />
      </Pressable>
    </View>
  </Card>
);

export const StatTile = ({
  label,
  value,
  icon,
  tint,
  locale,
}: {
  label: string;
  value: string;
  icon: IconName;
  tint: string;
  locale: Locale;
}) => (
  <View
    style={{ flex: 1, minWidth: 130, backgroundColor: tint, borderRadius: 14, padding: 12, gap: 4 }}
  >
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name={icon} size={20} color={c.brand.olive} />
      <Txt locale={locale} size={12} color={TEXT_MUTED} lines={2}>
        {label}
      </Txt>
    </View>
    <Txt locale={locale} size={22} bold>
      {value}
    </Txt>
  </View>
);

export const QuickAction = ({
  label,
  icon,
  onPress,
  locale,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  locale: Locale;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={{
      flex: 1,
      minWidth: 72,
      minHeight: 84,
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: "#F1EBD8",
      borderRadius: 14,
      padding: 8,
    }}
  >
    <Icon name={icon} size={24} color={c.brand.olive} />
    <Txt locale={locale} size={11} align="center">
      {label}
    </Txt>
  </Pressable>
);

export const ListRow = ({
  title,
  subtitle,
  trailing,
  icon,
  locale,
  onPress,
  tint = "#FBE9DC",
  iconColor = c.brand.terracotta,
}: {
  title: string;
  subtitle?: string;
  trailing?: string;
  icon: IconName;
  locale: Locale;
  onPress?: () => void;
  tint?: string;
  iconColor?: string;
}) => (
  <Pressable
    accessibilityRole={onPress ? "button" : undefined}
    onPress={onPress}
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 56,
      paddingVertical: 6,
    }}
  >
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: tint,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={icon} size={20} color={iconColor} />
    </View>
    <View style={{ flex: 1 }}>
      <Txt locale={locale} size={14} bold>
        {title}
      </Txt>
      {subtitle ? (
        <Txt locale={locale} size={12} color={TEXT_MUTED}>
          {subtitle}
        </Txt>
      ) : null}
    </View>
    {trailing ? (
      <Txt locale={locale} size={14} bold>
        {trailing}
      </Txt>
    ) : null}
    {onPress ? <Icon name="right" size={16} color={TEXT_MUTED} flip={locale === "ar"} /> : null}
  </Pressable>
);

export const Pill = ({
  label,
  locale,
  color,
}: {
  label: string;
  locale: Locale;
  color: string;
}) => (
  <View
    style={{
      alignSelf: "flex-start",
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 2,
      backgroundColor: color + "26",
    }}
  >
    <Txt locale={locale} size={12} bold color={color}>
      {label}
    </Txt>
  </View>
);

/** Bande d'information « bientôt » : fonctions pas encore disponibles, jamais présentées comme actives. */
export const SoonNote = ({ text, locale }: { text: string; locale: Locale }) => (
  <View
    accessibilityRole="text"
    style={{
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.semantic.warning,
      backgroundColor: "#FFF6E0",
      padding: 10,
    }}
  >
    <Txt locale={locale} size={12} color={c.semantic.warning} bold>
      {text}
    </Txt>
  </View>
);

/** Onglets (planches) : icône + libellé, actif dans la couleur de l'univers ; marge basse = barre système. */
export const TabBar = ({
  items,
  icons,
  activeId,
  onSelect,
  locale,
  experience,
}: {
  items: readonly NavItem[];
  icons: Record<string, IconName>;
  activeId: string;
  onSelect: (id: string) => void;
  locale: Locale;
  experience: Experience;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        backgroundColor: c.semantic.surface,
        borderTopWidth: 1,
        borderTopColor: CARD_BORDER,
        paddingBottom: insets.bottom,
      }}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        const color = active ? accent(experience) : TEXT_MUTED;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(item.id)}
            style={{
              flex: 1,
              minHeight: 56,
              alignItems: "center",
              justifyContent: "center",
              gap: 2,
              paddingVertical: 4,
            }}
          >
            <Icon name={icons[item.id] ?? "home"} size={22} color={color} />
            <Txt locale={locale} size={11} bold={active} color={color} lines={2} align="center">
              {t(locale, item.labelKey as MessageKey)}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
};

const TRACK_STEPS = ["paid_simulated", "preparing", "shipped", "delivered"] as const;
const TRACK_KEYS = ["track.paid", "track.preparing", "track.shipped", "track.delivered"] as const;

/** Frise de suivi en 4 étapes (planches : identique côté acheteur et vendeur). Suit le sens de lecture : inversée en arabe (RTL natif). */
export const OrderTimeline = ({
  locale,
  status,
  color,
}: {
  locale: Locale;
  status: string;
  color: string;
}) => {
  if (status === "refused" || status === "cancelled" || status === "returned") {
    return (
      <Txt locale={locale} size={12} bold color={c.brand.terracotta}>
        {t(locale, status === "refused" ? "track.refused" : "track.cancelled")}
      </Txt>
    );
  }
  const idx = TRACK_STEPS.indexOf(status as (typeof TRACK_STEPS)[number]);
  return (
    <View
      accessible
      accessibilityLabel={idx < 0 ? undefined : t(locale, TRACK_KEYS[idx]!)}
      style={{ flexDirection: "row", alignItems: "flex-start" }}
    >
      {TRACK_KEYS.map((k, i) => {
        const done = i <= idx;
        return (
          <View key={k} style={{ flex: 1, alignItems: "center", gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", width: "100%" }}>
              <View
                style={{
                  flex: 1,
                  height: 3,
                  backgroundColor: i === 0 ? "transparent" : i <= idx ? color : "#D9CFB8",
                }}
              />
              <View
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  backgroundColor: done ? color : "#FFFFFF",
                  borderWidth: 2,
                  borderColor: done ? color : "#B8AD92",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {done ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
              </View>
              <View
                style={{
                  flex: 1,
                  height: 3,
                  backgroundColor:
                    i === TRACK_KEYS.length - 1 ? "transparent" : i < idx ? color : "#D9CFB8",
                }}
              />
            </View>
            <Txt locale={locale} size={11} bold={i === idx} color={done ? "#2B3317" : "#596047"}>
              {t(locale, k)}
            </Txt>
          </View>
        );
      })}
    </View>
  );
};
