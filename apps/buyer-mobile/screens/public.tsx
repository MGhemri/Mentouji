import { useState } from "react";
import { View } from "react-native";
import { WILAYAS, type ProductSummary } from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { CategoryTile, Hero, RegionTile, SearchBox, SectionHeader, Txt } from "@mentouji/ui-native";
import { useProducts } from "../data";
import { Loading, ProductGrid, REGION_TINTS, regionLabel } from "./shared";

const CATEGORIES = [
  { key: "cat.oil", glyph: "huile", term: "huile" },
  { key: "cat.honey", glyph: "miel", term: "miel" },
  { key: "cat.dates", glyph: "datte", term: "datte" },
  { key: "cat.craft", glyph: "artisan", term: "pot" },
] as const;

/** Accueil Public (planche Public) : recherche, bandeau, catégories, régions (wilayas), sélection de produits. */
export const PublicHome = ({
  locale,
  onSearch,
  onAdd,
  onOpen,
}: {
  locale: Locale;
  onSearch: (query: string, origin?: string) => void;
  onAdd: (p: ProductSummary) => void;
  onOpen: (p: ProductSummary) => void;
}) => {
  const [q, setQ] = useState("");
  const featured = useProducts({});
  return (
    <View style={{ gap: 14 }}>
      <SearchBox
        locale={locale}
        placeholder={t(locale, "home.search")}
        value={q}
        onChange={setQ}
        onSubmit={() => onSearch(q)}
      />
      <Hero
        locale={locale}
        title={t(locale, "home.hero.title")}
        cta={t(locale, "home.hero.cta")}
        onCta={() => onSearch("")}
      />
      <SectionHeader
        locale={locale}
        title={t(locale, "home.categories")}
        action={t(locale, "common.seeall")}
        onAction={() => onSearch("")}
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        {CATEGORIES.map((c) => (
          <CategoryTile
            key={c.key}
            locale={locale}
            label={t(locale, c.key)}
            glyphName={c.glyph}
            onPress={() => onSearch(c.term)}
          />
        ))}
      </View>
      <SectionHeader
        locale={locale}
        title={t(locale, "home.regions")}
        action={t(locale, "common.seeall")}
        onAction={() => onSearch("")}
      />
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {WILAYAS.slice(0, 3).map((w, i) => (
          <RegionTile
            key={w.code}
            locale={locale}
            label={regionLabel(locale, i)}
            hint={w.region !== w.name ? (locale === "ar" ? w.regionAr : w.region) : undefined}
            tint={REGION_TINTS[i]!}
            onPress={() => onSearch("", w.region)}
          />
        ))}
      </View>
      <SectionHeader locale={locale} title={t(locale, "home.selection")} />
      {featured.state === "ready" ? (
        <ProductGrid
          items={featured.items.slice(0, 4)}
          locale={locale}
          experience="public"
          onAdd={onAdd}
          onOpen={onOpen}
        />
      ) : (
        <Loading state={featured.state} locale={locale} retry={() => void featured.reload()} />
      )}
      <Txt locale={locale} size={11} color="#596047">
        {t(locale, "app.tagline")}
      </Txt>
    </View>
  );
};
