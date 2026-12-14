import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import { fetchCommunes, fetchWilayas, filterGeo, type GeoItem } from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { PrimaryButton, Txt, type Auth } from "@mentouji/ui-native";
import { CFG } from "../data";

/**
 * Origine de la boutique : wilaya puis commune du référentiel. La valeur enregistrée est le nom français officiel
 * (texte) ; la base refuse tout nom absent du référentiel. Si le référentiel est injoignable, la valeur actuelle reste
 * affichée et modifiable seulement une fois le réseau revenu (aucune saisie libre qui serait refusée à l'enregistrement).
 */
export const OriginPicker = ({
  locale,
  auth,
  wilaya,
  commune,
  onChange,
}: {
  locale: Locale;
  auth: Auth;
  wilaya: string;
  commune: string;
  onChange: (next: { wilaya: string; commune: string }) => void;
}) => {
  const [wilayas, setWilayas] = useState<GeoItem[] | null>(null);
  const [communes, setCommunes] = useState<GeoItem[] | null>(null);
  const [wTerm, setWTerm] = useState("");
  const [cTerm, setCTerm] = useState("");
  const [wFailed, setWFailed] = useState(false);
  const [cFailed, setCFailed] = useState(false);
  const [tries, setTries] = useState(0); // « Réessayer » relance les deux lectures
  useEffect(() => {
    if (!CFG) return;
    void (async () => {
      const tok = await auth.token();
      const r = await fetchWilayas(CFG!, tok, locale);
      setWFailed(r === null); // un échec n'est pas un chargement : il reste réessayable
      setWilayas(r);
    })();
  }, [locale, auth.session, tries]);
  const code = wilayas?.find((w) => w.name === wilaya)?.id ?? "";
  useEffect(() => {
    setCommunes(null);
    setCFailed(false);
    setCTerm("");
    if (!CFG || !code) return;
    let live = true; // une réponse d'une wilaya précédente ne remplace pas la liste courante
    void (async () => {
      const tok = await auth.token();
      const r = await fetchCommunes(CFG!, tok, code, locale);
      if (!live) return;
      setCFailed(r === null);
      setCommunes(r ?? []);
    })();
    return () => {
      live = false;
    };
  }, [code, locale, tries]);
  const input = {
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#E4D9C4",
    borderRadius: 10,
    paddingHorizontal: 12,
    textAlign: locale === "ar" ? ("right" as const) : ("left" as const),
    color: "#1F2A14",
  };
  const label = (items: GeoItem[] | null, name: string) =>
    items?.find((i) => i.name === name)?.label ?? (name || "—");
  return (
    <View style={{ gap: 6 }}>
      <Txt locale={locale} bold>
        {`${t(locale, "shop.field.wilaya")} : ${label(wilayas, wilaya)}`}
      </Txt>
      {wFailed ? (
        <>
          <Txt locale={locale} color="#A52D32">
            {t(locale, "shop.geo.error")}
          </Txt>
          <PrimaryButton
            locale={locale}
            label={t(locale, "action.retry")}
            onPress={() => setTries((x) => x + 1)}
          />
        </>
      ) : wilayas === null ? (
        <Txt locale={locale}>{t(locale, "cart.field.loading")}</Txt>
      ) : (
        <>
          <TextInput
            accessibilityLabel={t(locale, "shop.field.wilaya")}
            placeholder={t(locale, "cartm.geo.search")}
            placeholderTextColor="#596047"
            value={wTerm}
            onChangeText={setWTerm}
            style={input}
          />
          {filterGeo(wilayas, wTerm).map((w) => (
            <PrimaryButton
              key={w.id}
              locale={locale}
              label={`${wilaya === w.name ? "● " : "○ "}${w.label}`}
              onPress={() =>
                onChange({ wilaya: w.name!, commune: wilaya === w.name ? commune : "" })
              }
            />
          ))}
        </>
      )}
      {code ? (
        <>
          <Txt locale={locale} bold>
            {`${t(locale, "shop.field.commune")} : ${label(communes, commune)}`}
          </Txt>
          {cFailed ? (
            <>
              <Txt locale={locale} color="#A52D32">
                {t(locale, "shop.geo.error")}
              </Txt>
              <PrimaryButton
                locale={locale}
                label={t(locale, "action.retry")}
                onPress={() => setTries((x) => x + 1)}
              />
            </>
          ) : communes === null ? (
            <Txt locale={locale}>{t(locale, "cart.field.loading")}</Txt>
          ) : (
            <>
              <TextInput
                accessibilityLabel={t(locale, "shop.field.commune")}
                placeholder={t(locale, "cartm.geo.search")}
                placeholderTextColor="#596047"
                value={cTerm}
                onChangeText={setCTerm}
                style={input}
              />
              {filterGeo(communes, cTerm).map((c) => (
                <PrimaryButton
                  key={c.id}
                  locale={locale}
                  label={`${commune === c.name ? "● " : "○ "}${c.label}`}
                  onPress={() => onChange({ wilaya, commune: c.name! })}
                />
              ))}
            </>
          )}
        </>
      ) : null}
    </View>
  );
};
