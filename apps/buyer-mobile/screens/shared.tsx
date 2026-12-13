import { View } from "react-native";
import {
  formatDinar,
  toCentimes,
  WILAYAS,
  type ProductSummary,
  type ViewState,
} from "@mentouji/domain";
import { intlLocale, type Locale, t } from "@mentouji/i18n";
import { ProductTile, StateCard, accent, type Experience } from "@mentouji/ui-native";

export const price = (locale: Locale, cents: number | null): string | null =>
  cents == null ? null : formatDinar(toCentimes(String(cents)), intlLocale(locale));

export const productName = (locale: Locale, p: ProductSummary) =>
  locale === "ar" && p.name_ar ? p.name_ar : p.name_fr;

export const REGION_TINTS = ["#5B7F4A", "#C58A3D", "#8C6A4A", "#4F7C8A", "#7A5C8C"];
export const regionLabel = (locale: Locale, i: number) =>
  locale === "ar" ? WILAYAS[i]!.nameAr : WILAYAS[i]!.name;

/** Grille 2 colonnes de produits (cartes : visuel, nom, origine, prix, ajout au panier). */
export const ProductGrid = ({
  items,
  locale,
  experience,
  onAdd,
  onOpen,
}: {
  items: ProductSummary[];
  locale: Locale;
  experience: Experience;
  onAdd: (p: ProductSummary) => void;
  onOpen: (p: ProductSummary) => void;
}) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
    {items.map((p) => (
      <View key={p.id} style={{ flexBasis: "47%", flexGrow: 1 }}>
        <ProductTile
          name={productName(locale, p)}
          origin={p.origin}
          price={price(locale, p.priceCents) ?? t(locale, "product.price.none")}
          locale={locale}
          accentColor={accent(experience)}
          onOpen={() => onOpen(p)}
          onAdd={() => onAdd(p)}
          addLabel={`${t(locale, "product.add")} — ${productName(locale, p)}`}
        />
      </View>
    ))}
  </View>
);

export const Loading = ({
  state,
  locale,
  retry,
}: {
  state: ViewState;
  locale: Locale;
  retry: () => void;
}) => <StateCard state={state} locale={locale} onRetry={retry} />;
