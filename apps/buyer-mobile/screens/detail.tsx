import { View } from "react-native";
import type { ProductSummary } from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { Card, Icon, Illustration, Pill, Txt, accent, type Experience } from "@mentouji/ui-native";
import { Pressable } from "react-native";
import { price, productName } from "./shared";

/** Fiche produit : visuel, nom, origine, prix et ajout au panier (les contrôles d'offre/stock sont ceux du serveur). */
export const ProductDetail = ({
  locale,
  product,
  experience,
  onAdd,
}: {
  locale: Locale;
  product: ProductSummary;
  experience: Experience;
  onAdd: (p: ProductSummary) => void;
}) => (
  <View style={{ gap: 14 }}>
    <View
      style={{
        alignItems: "center",
        backgroundColor: "#F4E9D2",
        borderRadius: 18,
        paddingVertical: 24,
      }}
    >
      <Illustration name={productName(locale, product)} size={150} tint="#EBDDBE" />
    </View>
    <Txt locale={locale} size={22} bold serif>
      {productName(locale, product)}
    </Txt>
    {product.origin ? <Pill locale={locale} label={product.origin} color="#397D24" /> : null}
    <Card style={{ gap: 4 }}>
      <Txt locale={locale} size={24} bold>
        {price(locale, product.priceCents) ?? t(locale, "product.price.none")}
      </Txt>
      {product.unit ? (
        <Txt locale={locale} size={12} color="#596047">
          {product.unit}
        </Txt>
      ) : null}
    </Card>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(locale, "product.add")}
      onPress={() => onAdd(product)}
      style={{
        minHeight: 52,
        borderRadius: 12,
        backgroundColor: accent(experience),
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
      }}
    >
      <Icon name="cart" size={20} color="#FFFFFF" />
      <Txt locale={locale} size={15} bold color="#FFFFFF">
        {t(locale, "product.add")}
      </Txt>
    </Pressable>
  </View>
);
