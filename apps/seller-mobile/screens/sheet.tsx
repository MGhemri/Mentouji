import { useEffect, useState } from "react";
import { Image, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  PRODUCT_STEPS,
  fetchProductPhotos,
  productPhotoAdd,
  type PhotoKind,
  type ProductPhoto,
  productFormatAdd,
  productSubmit,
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
  const extra = idx >= PRODUCT_STEPS.length;
  const photoStep = idx === PRODUCT_STEPS.length;
  const [photos, setPhotos] = useState<{ photos: ProductPhoto[]; ok: boolean }>({
    photos: [],
    ok: false,
  });
  const [fmt, setFmt] = useState<Record<string, string>>({ unit: "unité", lot: "L1" });
  const [added, setAdded] = useState(0);
  const step = PRODUCT_STEPS[Math.min(idx, PRODUCT_STEPS.length - 1)]!;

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
    setIdx(idx + 1);
    setStatus("idle");
  };
  const addFormat = async () => {
    if (!CFG) return;
    const tok = await auth.token();
    const r = tok
      ? await productFormatAdd(CFG, tok, productId, {
          code: fmt.code ?? "",
          unit: fmt.unit ?? "",
          weightG: fmt.weight ?? "",
          priceDa: fmt.price ?? "",
          qty: fmt.qty ?? "",
          lot: fmt.lot ?? "",
          bestBefore: fmt.best_before ?? "",
        })
      : null;
    if (!r?.ok) return setStatus("error");
    setAdded((n) => n + 1);
    setFmt({ unit: "unité", lot: "L1" });
    setStatus("idle");
  };
  const loadPhotos = async () => {
    if (!CFG) return;
    const tok = await auth.token();
    const r = tok ? await fetchProductPhotos(CFG, tok, productId) : null;
    if (r) setPhotos(r);
  };
  useEffect(() => {
    if (photoStep || idx > PRODUCT_STEPS.length) void loadPhotos();
  }, [idx]);
  const pick = async (kind: PhotoKind, camera: boolean) => {
    if (!CFG) return;
    const perm = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setStatus("error");
    const res = await (
      camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync
    )({
      mediaTypes: ["images"],
      quality: 0.7,
      allowsEditing: false,
    });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return;
    const tok = await auth.token();
    if (!tok) return setStatus("error");
    const blob = await (await fetch(asset.uri)).blob();
    const mime = asset.mimeType ?? blob.type ?? "image/jpeg";
    const r = await productPhotoAdd(CFG, tok, productId, kind, {
      body: blob,
      mime,
      size: blob.size,
    });
    if (!r.ok) return setStatus("error");
    setStatus("idle");
    await loadPhotos();
  };
  const submit = async () => {
    if (!CFG) return;
    const tok = await auth.token();
    const r = tok ? await productSubmit(CFG, tok, productId) : null;
    setStatus(r?.ok ? "done" : "error");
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
        {t(locale, "shop.step")} {idx + 1} / {PRODUCT_STEPS.length + 2} —{" "}
        {t(
          locale,
          (photoStep
            ? "fiche.step.photos"
            : extra
              ? "fiche.step.formats"
              : `fiche.step.${step.id}`) as never,
        )}
      </Txt>
      <Txt locale={locale}>
        {t(
          locale,
          (photoStep
            ? "fiche.help.photos"
            : extra
              ? "fiche.help.formats"
              : `fiche.help.${step.id}`) as never,
        )}
      </Txt>
      {photoStep ? (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {photos.photos.map((ph) => (
              <Image
                key={ph.id}
                source={{ uri: ph.url }}
                accessibilityLabel={t(locale, `fiche.photo.${ph.kind}` as never)}
                style={{ width: 88, height: 88, borderRadius: 8 }}
              />
            ))}
          </View>
          <Txt locale={locale}>{t(locale, photos.ok ? "fiche.photo.ok" : "fiche.photo.rule")}</Txt>
          {(["main", "label", "extra"] as const).map((k) => (
            <View key={k} style={{ gap: 6 }}>
              <PrimaryButton
                locale={locale}
                label={t(locale, `fiche.photo.add.${k}` as never)}
                onPress={() => void pick(k, true)}
              />
              <PrimaryButton
                locale={locale}
                label={t(locale, "sheetm.photo.gallery")}
                onPress={() => void pick(k, false)}
              />
              <Txt locale={locale}>{t(locale, `fiche.photo.hint.${k}` as never)}</Txt>
            </View>
          ))}
          <PrimaryButton
            locale={locale}
            label={t(locale, "shop.next")}
            onPress={() => setIdx(idx + 1)}
          />
        </>
      ) : null}
      {extra && !photoStep
        ? (["code", "unit", "weight", "price", "qty", "lot", "best_before"] as const).map((f) => (
            <View key={f} style={{ gap: 4 }}>
              <Txt locale={locale} bold>
                {t(locale, `fiche.format.${f}` as never)}
              </Txt>
              <TextInput
                accessibilityLabel={t(locale, `fiche.format.${f}` as never)}
                placeholder={t(locale, `fiche.format.hint.${f}` as never)}
                placeholderTextColor="#596047"
                value={fmt[f] ?? ""}
                onChangeText={(v) => setFmt((x) => ({ ...x, [f]: v }))}
                keyboardType={
                  f === "weight" || f === "qty"
                    ? "number-pad"
                    : f === "price"
                      ? "decimal-pad"
                      : "default"
                }
                style={{
                  minHeight: 44,
                  borderWidth: 1,
                  borderColor: "#E4D9C4",
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  textAlign: locale === "ar" ? "right" : "left",
                  color: "#1F2A14",
                }}
              />
            </View>
          ))
        : null}
      {extra && !photoStep ? (
        <>
          <Txt locale={locale}>{`${t(locale, "sheetm.formats.added")} : ${added}`}</Txt>
          <PrimaryButton
            locale={locale}
            label={t(locale, "sheetm.format.add")}
            onPress={() => void addFormat()}
          />
          <PrimaryButton
            locale={locale}
            label={t(locale, "fiche.submit")}
            onPress={() => void submit()}
          />
        </>
      ) : null}
      {(extra ? [] : step.fields).map((f) => (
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
      {status === "done" ? <Txt locale={locale}>{t(locale, "fiche.sent")}</Txt> : null}
      {extra ? null : (
        <PrimaryButton locale={locale} label={t(locale, "shop.next")} onPress={() => void save()} />
      )}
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
