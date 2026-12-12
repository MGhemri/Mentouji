import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import {
  PRODUCT_STEPS,
  fetchProductDetails,
  productStepSave,
  type ShopProfile,
} from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { type Auth, Card, PrimaryButton, Txt } from "@mentouji/ui-native";
import { CFG } from "../data";

const MULTILINE = new Set([
  "description_fr",
  "description_ar",
  "know_how_fr",
  "know_how_ar",
  "ingredients_fr",
  "ingredients_ar",
]);
const NUMERIC = new Set([
  "moq",
  "prep_days",
  "pack_weight_g",
  "pack_length_cm",
  "pack_width_cm",
  "pack_height_cm",
]);

/** Fiche produit en volets : un volet à la fois, enregistré à chaque étape ; les champs laissés vides reprennent la boutique. */
export function ProductSheet({
  locale,
  auth,
  productId,
}: {
  locale: Locale;
  auth: Auth;
  productId: string;
}) {
  const [idx, setIdx] = useState(0);
  const [saved, setSaved] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [details, setDetails] = useState<ShopProfile>({});
  const [status, setStatus] = useState<"idle" | "error" | "done">("idle");
  const step = PRODUCT_STEPS[idx]!;

  useEffect(() => {
    if (!CFG) return;
    void (async () => {
      const tok = await auth.token();
      const d = tok ? await fetchProductDetails(CFG!, tok, productId) : null;
      if (d) {
        setDetails(d);
        setSaved(d.steps_done ?? []);
      }
    })();
  }, [productId]);

  const current = (f: string) => values[f] ?? String(details[f] ?? "");
  const save = async () => {
    if (!CFG) return;
    const tok = await auth.token();
    const body: Record<string, string> = {};
    for (const f of step.fields) body[f] = current(f);
    const r = tok ? await productStepSave(CFG, tok, productId, step.id, body) : null;
    if (!r?.ok) return setStatus("error");
    setSaved((s) => [...new Set([...s, step.id])]);
    if (idx + 1 < PRODUCT_STEPS.length) {
      setIdx(idx + 1);
      setStatus("idle");
    } else setStatus("done");
  };

  return (
    <Card>
      <Txt locale={locale} bold>
        {t(locale, "fiche.title")}
      </Txt>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={t(locale, "fiche.progress")}
        style={{ height: 8, borderRadius: 4, backgroundColor: "#E4D9C4", overflow: "hidden" }}
      >
        <View
          style={{
            height: 8,
            width: `${(saved.filter((s) => PRODUCT_STEPS.some((p) => p.id === s)).length / PRODUCT_STEPS.length) * 100}%`,
            backgroundColor: "#B8860B",
          }}
        />
      </View>
      <Txt locale={locale}>
        {t(locale, "shop.step")} {idx + 1} / {PRODUCT_STEPS.length} —{" "}
        {t(locale, `fiche.step.${step.id}` as never)}
      </Txt>
      <Txt locale={locale}>{t(locale, `fiche.help.${step.id}` as never)}</Txt>
      {step.fields.map((f) => (
        <View key={f} style={{ gap: 4 }}>
          <Txt locale={locale} bold>
            {t(locale, `fiche.field.${f}` as never)}
          </Txt>
          <TextInput
            accessibilityLabel={t(locale, `fiche.field.${f}` as never)}
            placeholder={t(locale, `fiche.hint.${f}` as never)}
            placeholderTextColor="#596047"
            value={current(f)}
            onChangeText={(v) => setValues((s) => ({ ...s, [f]: v }))}
            multiline={MULTILINE.has(f)}
            keyboardType={NUMERIC.has(f) ? "number-pad" : "default"}
            style={{
              minHeight: MULTILINE.has(f) ? 96 : 44,
              borderWidth: 1,
              borderColor: "#E4D9C4",
              borderRadius: 10,
              paddingHorizontal: 12,
              textAlign: locale === "ar" || f.endsWith("_ar") ? "right" : "left",
              writingDirection: locale === "ar" || f.endsWith("_ar") ? "rtl" : "ltr",
              color: "#1F2A14",
            }}
          />
        </View>
      ))}
      {status === "error" ? (
        <Txt locale={locale} bold>
          {t(locale, "fiche.error")}
        </Txt>
      ) : null}
      {status === "done" ? <Txt locale={locale}>{t(locale, "sheetm.done")}</Txt> : null}
      <PrimaryButton
        locale={locale}
        label={t(locale, idx + 1 < PRODUCT_STEPS.length ? "shop.next" : "shop.finish")}
        onPress={() => void save()}
      />
      {idx > 0 ? (
        <PrimaryButton
          locale={locale}
          label={t(locale, "shopm.back")}
          onPress={() => setIdx(idx - 1)}
        />
      ) : null}
      <Txt locale={locale}>{t(locale, "sheetm.web")}</Txt>
    </Card>
  );
}
