import { useEffect, useState } from "react";
import { View } from "react-native";
import { fetchStorePayments, type ProductSummary } from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { Card, Icon, Illustration, Pill, Txt, accent, type Experience } from "@mentouji/ui-native";
import { Pressable } from "react-native";
import { CFG, DEMO } from "../data";
import { price, productName } from "./shared";

/** Fiche produit : visuel, nom, origine, prix et ajout au panier (les contrôles d'offre/stock sont ceux du serveur). */
export const ProductDetail = ({
  locale,
  product,
  experience,
  onAdd,
  getToken,
  signedIn,
}: {
  locale: Locale;
  product: ProductSummary;
  experience: Experience;
  onAdd: (p: ProductSummary) => void;
  getToken: () => Promise<string | null>;
  signedIn: boolean;
}) => {
  // Modes de paiement réellement activés par la boutique (jamais supposés) ; en démonstration : données fictives.
  const [methods, setMethods] = useState<string[] | null>(DEMO ? ["cod"] : null);
  useEffect(() => {
    if (DEMO || !CFG || !signedIn || !product.storeId) return;
    let live = true;
    void (async () => {
      const tok = await getToken();
      if (!tok || !product.storeId) return;
      const r = await fetchStorePayments(CFG!, tok, product.storeId, fetch, product.id);
      if (live && r.state === "ready") setMethods(r.methods);
    })();
    return () => {
      live = false;
    };
  }, [product.storeId, signedIn]);
  return (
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
      <Card style={{ gap: 8 }}>
        <Txt locale={locale} size={14} bold>
          {t(locale, "product.pay.title")}
        </Txt>
        {methods && methods.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {methods.map((m) => (
              <Pill
                key={m}
                locale={locale}
                label={t(locale, `product.pay.${m}` as never)}
                color="#397D24"
              />
            ))}
          </View>
        ) : (
          <Txt locale={locale} size={12} color="#596047">
            {t(locale, signedIn ? "product.pay.none" : "product.pay.login")}
          </Txt>
        )}
        <Txt locale={locale} size={14} bold>
          {t(locale, "product.delivery.title")}
        </Txt>
        <Txt locale={locale} size={12} color="#596047">
          {t(locale, "product.delivery.unknown")}
        </Txt>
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
};
