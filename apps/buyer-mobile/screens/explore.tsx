import { useState } from "react";
import { Pressable, View } from "react-native";
import type { ProductSummary } from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { Pill, SearchBox, Txt, type Experience } from "@mentouji/ui-native";
import { useProducts } from "../data";
import { Loading, ProductGrid } from "./shared";

/** Explorer : recherche par nom et filtre d'origine ; mêmes règles d'accès (RLS, audience) pour Particulier et Entreprise. */
export const Explore = ({
  locale,
  experience,
  initialQuery,
  initialOrigin,
  onAdd,
  onOpen,
}: {
  locale: Locale;
  experience: Experience;
  initialQuery: string;
  initialOrigin?: string;
  onAdd: (p: ProductSummary) => void;
  onOpen: (p: ProductSummary) => void;
}) => {
  const [q, setQ] = useState(initialQuery);
  const [submitted, setSubmitted] = useState(initialQuery);
  const [origin, setOrigin] = useState(initialOrigin);
  const list = useProducts({ query: submitted, origin });
  return (
    <View style={{ gap: 14 }}>
      <Txt locale={locale} size={22} bold serif>
        {t(locale, "explore.title")}
      </Txt>
      <SearchBox
        locale={locale}
        placeholder={t(locale, "home.search")}
        value={q}
        onChange={setQ}
        onSubmit={() => setSubmitted(q)}
      />
      {origin ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(locale, "explore.clear")}
          onPress={() => setOrigin(undefined)}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Pill
            locale={locale}
            label={`${t(locale, "explore.filter")} ${origin} ✕`}
            color="#397D24"
          />
        </Pressable>
      ) : null}
      {list.state === "ready" ? (
        <ProductGrid
          items={list.items}
          locale={locale}
          experience={experience}
          onAdd={onAdd}
          onOpen={onOpen}
        />
      ) : list.state === "empty" ? (
        <Txt locale={locale}>{t(locale, "explore.empty")}</Txt>
      ) : (
        <Loading state={list.state} locale={locale} retry={() => void list.reload()} />
      )}
    </View>
  );
};
