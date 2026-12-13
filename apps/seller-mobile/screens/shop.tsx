import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import {
  SHOP_STEPS,
  fetchShopProfile,
  shopStepSave,
  type MyStore,
  type ShopProfile,
} from "@mentouji/domain";
import { type Locale, t } from "@mentouji/i18n";
import { type Auth, Card, PrimaryButton, Txt } from "@mentouji/ui-native";
import { OriginPicker } from "./origin";
import { CFG } from "../data";

const MULTILINE = new Set(["story_fr", "story_ar", "know_how_fr", "know_how_ar"]);

/** Assistant « Ma boutique » : un volet à la fois, enregistré à chaque étape (brouillon), aide et exemple sous chaque champ. */
export function ShopWizard({
  locale,
  auth,
  stores,
}: {
  locale: Locale;
  auth: Auth;
  stores: MyStore[];
}) {
  const store = stores[0];
  const [idx, setIdx] = useState(0);
  const [profile, setProfile] = useState<ShopProfile>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"idle" | "saving" | "error" | "done">("idle");
  const step = SHOP_STEPS[idx]!;
  const saved = (profile.steps_done ?? []).length;

  useEffect(() => {
    if (!CFG || !store) return;
    void (async () => {
      const tok = await auth.token();
      const p = tok ? await fetchShopProfile(CFG, tok, store.id) : null;
      if (p) setProfile(p);
    })();
  }, [store?.id]);

  if (!store) return <Txt locale={locale}>{t(locale, "shop.error")}</Txt>;
  const current = (f: string) => values[f] ?? String(profile[f] ?? "");

  const save = async () => {
    if (!CFG) return;
    setStatus("saving");
    const tok = await auth.token();
    const body: Record<string, string> = {};
    for (const f of step.fields) body[f] = current(f);
    const r = tok ? await shopStepSave(CFG, tok, store.id, step.id, body) : null;
    if (!r?.ok) return setStatus("error");
    setProfile((p) => ({
      ...p,
      ...body,
      steps_done: [...new Set([...(p.steps_done ?? []), step.id])],
    }));
    if (idx + 1 < SHOP_STEPS.length) {
      setIdx(idx + 1);
      setStatus("idle");
    } else setStatus("done");
  };

  return (
    <View style={{ gap: 12 }} testID="shop-wizard">
      <Txt locale={locale} size={22} bold serif>
        {t(locale, "shop.title")}
      </Txt>
      <Txt locale={locale}>{t(locale, "shop.intro")}</Txt>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={t(locale, "shop.progress")}
        style={{ height: 8, borderRadius: 4, backgroundColor: "#E4D9C4", overflow: "hidden" }}
      >
        <View
          style={{
            height: 8,
            width: `${(saved / SHOP_STEPS.length) * 100}%`,
            backgroundColor: "#B8860B",
          }}
        />
      </View>
      <Txt locale={locale}>
        {t(locale, "shop.step")} {idx + 1} / {SHOP_STEPS.length} — {saved} {t(locale, "shop.saved")}
      </Txt>
      <Card>
        <Txt locale={locale} bold>
          {t(locale, `shop.step.${step.id}` as never)}
        </Txt>
        <Txt locale={locale}>{t(locale, `shop.help.${step.id}` as never)}</Txt>
        {step.id === "origine" ? (
          <OriginPicker
            locale={locale}
            auth={auth}
            wilaya={current("wilaya")}
            commune={current("commune")}
            onChange={(n) => setValues((s) => ({ ...s, wilaya: n.wilaya, commune: n.commune }))}
          />
        ) : null}
        {step.fields
          .filter((f) => !(step.id === "origine" && (f === "wilaya" || f === "commune")))
          .map((f) => (
            <View key={f} style={{ gap: 4 }}>
              <Txt locale={locale} bold>
                {t(locale, `shop.field.${f}` as never)}
              </Txt>
              <TextInput
                accessibilityLabel={t(locale, `shop.field.${f}` as never)}
                placeholder={t(locale, `shop.hint.${f}` as never)}
                placeholderTextColor="#596047"
                value={current(f)}
                onChangeText={(v) => setValues((s) => ({ ...s, [f]: v }))}
                multiline={MULTILINE.has(f)}
                keyboardType={
                  f === "lead_time_days" ? "number-pad" : f === "phone" ? "phone-pad" : "default"
                }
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
            {t(locale, "shop.error")}
          </Txt>
        ) : null}
        {status === "done" ? <Txt locale={locale}>{t(locale, "shop.done")}</Txt> : null}
        <PrimaryButton
          locale={locale}
          label={t(locale, idx + 1 < SHOP_STEPS.length ? "shop.next" : "shop.finish")}
          onPress={() => void save()}
        />
        {idx > 0 ? (
          <PrimaryButton
            locale={locale}
            label={t(locale, "shopm.back")}
            onPress={() => setIdx(idx - 1)}
          />
        ) : null}
      </Card>
      <Txt locale={locale}>{t(locale, "shopm.payment.note")}</Txt>
    </View>
  );
}
