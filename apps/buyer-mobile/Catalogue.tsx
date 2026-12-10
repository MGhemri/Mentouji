import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { type CatalogueResult, fetchCatalogue, type ViewState } from "@mentouji/domain";
import type { Locale } from "@mentouji/i18n";
import { t } from "@mentouji/i18n";
import { AppText, StateCard } from "@mentouji/ui-native";

/** Catalogue public réel (lecture seule, clé publique, droits = RLS). Rendu seulement si l'environnement de l'app le fournit. */
export const Catalogue = ({
  locale,
  url,
  anonKey,
}: {
  locale: Locale;
  url: string;
  anonKey: string;
}) => {
  const [state, setState] = useState<ViewState>("loading");
  const [result, setResult] = useState<CatalogueResult>({ state: "empty", items: [] });
  const load = useCallback(async () => {
    setState("loading");
    const r = await fetchCatalogue({ url, anonKey });
    setResult(r);
    setState(r.state);
  }, [url, anonKey]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <View style={{ gap: 8 }} accessibilityLabel={t(locale, "catalog.title")}>
      <AppText locale={locale} size={20} bold>
        {t(locale, "catalog.title")}
      </AppText>
      {result.state === "ready" && state === "ready" ? (
        result.items.map((p) => (
          <AppText key={p.id} locale={locale}>
            {locale === "ar" && p.name_ar ? p.name_ar : p.name_fr}
          </AppText>
        ))
      ) : (
        <StateCard state={state} locale={locale} onRetry={() => void load()} />
      )}
    </View>
  );
};
