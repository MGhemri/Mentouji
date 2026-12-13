import { View } from "react-native";
import { type Locale, t } from "@mentouji/i18n";
import {
  Card,
  CategoryTile,
  Hero,
  ListRow,
  Pill,
  QuickAction,
  SearchBox,
  SectionHeader,
  SoonNote,
  Txt,
  accent,
} from "@mentouji/ui-native";
import { useStores } from "../data";

const SEGMENTS = [
  { key: "biz.seg.restaurants", icon: "store" },
  { key: "biz.seg.hotels", icon: "building" },
  { key: "biz.seg.grocers", icon: "bag" },
  { key: "biz.seg.companies", icon: "building" },
] as const;
const CATS = [
  { key: "biz.cat.oils", glyph: "huile", term: "huile" },
  { key: "biz.cat.honey", glyph: "miel", term: "miel" },
  { key: "biz.cat.dates", glyph: "datte", term: "datte" },
  { key: "biz.cat.spices", glyph: "épice", term: "épice" },
] as const;

/** Accueil Business (planche Business) : approvisionnement, segments, catégories, producteurs partenaires.
 *  Tarifs négociés, réapprovisionnement, commandes récurrentes et comparaison de devis : NON disponibles, annoncés « bientôt ». */
export const BusinessHome = ({
  locale,
  onSearch,
  onTab,
}: {
  locale: Locale;
  onSearch: (query: string) => void;
  onTab: (id: string) => void;
}) => {
  const stores = useStores();
  return (
    <View style={{ gap: 16 }}>
      <SearchBox
        locale={locale}
        placeholder={t(locale, "home.search")}
        onSubmit={() => onSearch("")}
      />
      <Hero
        tone="blue"
        locale={locale}
        title={t(locale, "biz.hero.title")}
        subtitle={`• ${t(locale, "biz.hero.line1")}\n• ${t(locale, "biz.hero.line2")}`}
        cta={t(locale, "biz.hero.cta")}
        onCta={() => onSearch("")}
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        {SEGMENTS.map((s) => (
          <QuickAction
            key={s.key}
            locale={locale}
            icon={s.icon}
            label={t(locale, s.key)}
            onPress={() => onSearch("")}
          />
        ))}
      </View>
      <SectionHeader
        locale={locale}
        title={t(locale, "biz.categories")}
        action={t(locale, "common.seeall")}
        onAction={() => onSearch("")}
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        {CATS.map((c) => (
          <CategoryTile
            key={c.key}
            locale={locale}
            label={t(locale, c.key)}
            glyphName={c.glyph}
            tint="#E3EEF4"
            onPress={() => onSearch(c.term)}
          />
        ))}
      </View>
      <Card style={{ gap: 4 }}>
        <ListRow
          locale={locale}
          icon="tag"
          tint="#E3EEF4"
          iconColor={accent("business")}
          title={t(locale, "biz.negotiated")}
          subtitle={t(locale, "biz.negotiated.sub")}
          trailing={t(locale, "common.soon")}
        />
      </Card>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <QuickAction
          locale={locale}
          icon="repeat"
          label={`${t(locale, "biz.restock")}\n(${t(locale, "common.soon")})`}
          onPress={() => undefined}
        />
        <QuickAction
          locale={locale}
          icon="repeat"
          label={`${t(locale, "biz.recurring")}\n(${t(locale, "common.soon")})`}
          onPress={() => undefined}
        />
        <QuickAction
          locale={locale}
          icon="file"
          label={`${t(locale, "biz.rfq")}\n(${t(locale, "common.soon")})`}
          onPress={() => onTab("quotes")}
        />
      </View>
      <SectionHeader locale={locale} title={t(locale, "biz.partners")} />
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {stores.map((s) => (
          <Card key={s.id} style={{ flexBasis: "47%", flexGrow: 1, gap: 4 }}>
            <Txt locale={locale} size={13} bold lines={2}>
              {s.name}
            </Txt>
            <Pill
              locale={locale}
              label={`✓ ${t(locale, "biz.partner.verified")}`}
              color="#35633D"
            />
          </Card>
        ))}
      </View>
      <SoonNote locale={locale} text={t(locale, "biz.soon.note")} />
    </View>
  );
};

export const BusinessSoon = ({
  locale,
  title,
  body,
}: {
  locale: Locale;
  title: string;
  body: string;
}) => (
  <View style={{ gap: 12 }}>
    <Txt locale={locale} size={22} bold serif>
      {title}
    </Txt>
    <SoonNote locale={locale} text={body} />
  </View>
);
