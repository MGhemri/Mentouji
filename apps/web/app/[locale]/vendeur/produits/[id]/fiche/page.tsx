import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { removeProductPhoto, saveProductStep, uploadProductPhoto } from "./actions";
import { PSTEPS } from "./steps";

// Fiche produit en volets : brouillon enregistré à chaque étape ; origine, savoir-faire et saison reprennent la boutique si laissés vides.
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function FicheProduit({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ etape?: string; erreur?: string; envoye?: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !UUID.test(id)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const sp = await searchParams;
  const { data: product } = await client
    .from("products")
    .select("id,name_fr,name_ar,status,store_id,category_id")
    .eq("id", id)
    .maybeSingle();
  if (!product) notFound();
  const n = Math.min(Math.max(Number(sp.etape) || 1, 1), PSTEPS.length);
  const step = PSTEPS[n - 1]!;
  const { data: d } = await client
    .from("product_details")
    .select("*")
    .eq("product_id", id)
    .maybeSingle();
  const { data: shop } = await client
    .from("store_profiles")
    .select("*")
    .eq("store_id", product.store_id)
    .maybeSingle();
  const { data: skus } = await client
    .from("skus")
    .select("id,code,unit,net_weight_g,price_cents,audience")
    .eq("product_id", id)
    .order("code");
  const skuIds = (skus ?? []).map((s) => s.id);
  const { data: lots } = skuIds.length
    ? await client
        .from("stock_lots")
        .select("sku_id,lot_code,quantity_on_hand,best_before")
        .in("sku_id", skuIds)
    : { data: [] };
  const { data: photos } = await client
    .from("product_photos")
    .select("id,kind,storage_path")
    .eq("product_id", id)
    .order("position");
  const { data: photosOk } = await client.rpc("product_photos_ok", { p_product: id });
  const baseUrl = readPublicEnv()?.url ?? "";
  const { data: attrs } = await client
    .from("category_attributes")
    .select("id,label_fr,label_ar,hint_fr,hint_ar,kind,options")
    .eq("category_id", product.category_id)
    .order("position");
  const { data: attrValues } = await client
    .from("product_attribute_values")
    .select("attribute_id,value")
    .eq("product_id", id);
  const done: string[] = d?.steps_done ?? [];
  const row = d as Record<string, unknown> | null;
  const value = (name: string): string => {
    const v = row?.[name];
    return Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v);
  };
  const inherited = (name: string): string => {
    const s = shop as Record<string, unknown> | null;
    const key = name === "origin_place" ? "place" : name;
    const v = s?.[key];
    return v == null ? "" : String(v);
  };
  const name = locale === "ar" && product.name_ar ? product.name_ar : product.name_fr;
  const editable = product.status === "draft" || product.status === "rejected";
  const missing = [
    ...((skus ?? []).length === 0 ? [t(locale, "fiche.missing.sku")] : []),
    ...(photosOk === true ? [] : [t(locale, "fiche.missing.photos")]),
    ...(!done.includes("identite") ? [t(locale, "fiche.missing.identite")] : []),
  ];
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">
        {t(locale, "fiche.title")} — {name}
      </h1>
      <p>{t(locale, "fiche.intro")}</p>
      <progress max={PSTEPS.length} value={done.length} aria-label={t(locale, "fiche.progress")} />
      <p data-testid="fiche-progress">
        {t(locale, "shop.step")} {n} / {PSTEPS.length} — {done.length} / {PSTEPS.length}{" "}
        {t(locale, "shop.saved")}
      </p>
      <nav aria-label={t(locale, "fiche.progress")}>
        <ol
          style={{
            display: "flex",
            gap: "var(--space-2)",
            flexWrap: "wrap",
            listStyle: "none",
            padding: 0,
          }}
        >
          {PSTEPS.map((s, i) => (
            <li key={s.id}>
              <Link
                href={`/${locale}/vendeur/produits/${id}/fiche?etape=${i + 1}`}
                aria-current={i + 1 === n ? "step" : undefined}
              >
                {done.includes(s.id) ? "✓ " : ""}
                {t(locale, `fiche.step.${s.id}` as never)}
              </Link>
            </li>
          ))}
        </ol>
      </nav>
      {sp.envoye && <p role="status">{t(locale, "fiche.sent")}</p>}
      {sp.erreur && <p role="alert">{t(locale, "fiche.error")}</p>}
      <h2>{t(locale, `fiche.step.${step.id}` as never)}</h2>
      <p>{t(locale, `fiche.help.${step.id}` as never)}</p>
      {step.id === "photos" && (
        <>
          <ul
            data-testid="fiche-photos"
            style={{
              display: "flex",
              gap: "var(--space-2)",
              flexWrap: "wrap",
              listStyle: "none",
              padding: 0,
            }}
          >
            {(photos ?? []).map((ph) => (
              <li key={ph.id}>
                <img
                  src={`${baseUrl}/storage/v1/object/public/produits/${ph.storage_path}`}
                  alt={t(locale, `fiche.photo.${ph.kind}` as never)}
                  width={120}
                  height={120}
                  style={{ objectFit: "cover" }}
                />
                <br />
                {t(locale, `fiche.photo.${ph.kind}` as never)}
                <form action={removeProductPhoto}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="product" value={id} />
                  <input type="hidden" name="photo" value={ph.id} />
                  <button type="submit">{t(locale, "fiche.photo.remove")}</button>
                </form>
              </li>
            ))}
          </ul>
          <p>{photosOk === true ? t(locale, "fiche.photo.ok") : t(locale, "fiche.photo.rule")}</p>
          {(["main", "label", "extra"] as const).map((k) => (
            <form
              key={k}
              action={uploadProductPhoto}
              encType="multipart/form-data"
              style={{ display: "grid", gap: "var(--space-2)" }}
            >
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="product" value={id} />
              <input type="hidden" name="kind" value={k} />
              <label>
                {t(locale, `fiche.photo.add.${k}` as never)}
                <input
                  type="file"
                  name="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  required
                />
              </label>
              <small>{t(locale, `fiche.photo.hint.${k}` as never)}</small>
              <button type="submit">{t(locale, "fiche.photo.send")}</button>
            </form>
          ))}
        </>
      )}
      {step.id === "famille" && (attrs ?? []).length === 0 && (
        <p>{t(locale, "fiche.family.none")}</p>
      )}
      {step.id === "formats" && (
        <>
          <ul data-testid="fiche-skus">
            {(skus ?? []).map((s) => {
              const total = (lots ?? [])
                .filter((l) => l.sku_id === s.id)
                .reduce((a, l) => a + l.quantity_on_hand, 0);
              return (
                <li key={s.id}>
                  {s.code} ({s.unit}, {s.net_weight_g} g) —{" "}
                  {formatDinar(toCentimes(String(s.price_cents)), intlLocale(locale))} —{" "}
                  {t(locale, "seller.product.stock")} : {total}
                </li>
              );
            })}
          </ul>
          <p>{t(locale, "fiche.formats.add")}</p>
        </>
      )}
      <form action={saveProductStep} style={{ display: "grid", gap: "var(--space-3)" }}>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="product" value={id} />
        <input type="hidden" name="step" value={step.id} />
        {step.id === "formats" && (
          <>
            {(["code", "unit", "weight", "price", "qty", "lot", "best_before"] as const).map(
              (f) => (
                <label key={f}>
                  {t(locale, `fiche.format.${f}` as never)}
                  <input
                    name={f}
                    type={
                      f === "best_before"
                        ? "date"
                        : f === "weight" || f === "qty"
                          ? "number"
                          : "text"
                    }
                    inputMode={f === "price" ? "decimal" : undefined}
                    min={f === "weight" || f === "qty" ? 0 : undefined}
                    defaultValue={f === "unit" ? "unité" : f === "lot" ? "L1" : undefined}
                    placeholder={t(locale, `fiche.format.hint.${f}` as never)}
                  />
                  <small>{t(locale, `fiche.format.hint.${f}` as never)}</small>
                </label>
              ),
            )}
            <label>
              {t(locale, "seller.sku.audience")}
              <select name="audience" defaultValue="b2c">
                <option value="b2c">B2C</option>
                <option value="b2b">B2B</option>
                <option value="both">B2C + B2B</option>
              </select>
            </label>
          </>
        )}
        {step.id === "famille" &&
          (attrs ?? []).map((at) => {
            const cur = attrValues?.find((v) => v.attribute_id === at.id)?.value ?? "";
            const label = locale === "ar" ? at.label_ar : at.label_fr;
            const hint = (locale === "ar" ? at.hint_ar : at.hint_fr) ?? "";
            return (
              <label key={at.id}>
                {label}
                {at.kind === "choice" || at.kind === "yesno" ? (
                  <select name={`attr_${at.id}`} defaultValue={cur}>
                    <option value="">—</option>
                    {(at.kind === "yesno" ? ["yes", "no"] : at.options).map((o: string) => (
                      <option key={o} value={o}>
                        {at.kind === "yesno" ? t(locale, `fiche.family.${o}` as never) : o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    name={`attr_${at.id}`}
                    type="text"
                    inputMode={at.kind === "number" ? "decimal" : undefined}
                    maxLength={300}
                    defaultValue={cur}
                    placeholder={hint}
                  />
                )}
                {hint && <small>{hint}</small>}
              </label>
            );
          })}
        {step.fields.map((f) => {
          const label = t(locale, `fiche.field.${f.name}` as never);
          const hint = t(locale, `fiche.hint.${f.name}` as never);
          const rtl = f.name.endsWith("_ar") ? "rtl" : undefined;
          const fromShop = inherited(f.name);
          return (
            <label key={f.name}>
              {label}
              {f.kind === "area" ? (
                <textarea
                  name={f.name}
                  rows={4}
                  maxLength={f.max}
                  defaultValue={value(f.name)}
                  placeholder={fromShop || hint}
                  dir={rtl}
                />
              ) : f.kind === "check" ? (
                <input type="checkbox" name={f.name} defaultChecked={value(f.name) === "true"} />
              ) : f.kind === "select" ? (
                <select name={f.name} defaultValue={value(f.name) || "in_stock"}>
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {t(locale, `fiche.avail.${o}` as never)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  name={f.name}
                  type={f.kind === "int" ? "number" : f.kind === "date" ? "date" : "text"}
                  min={f.kind === "int" ? 0 : undefined}
                  maxLength={f.kind === "text" ? f.max : undefined}
                  defaultValue={value(f.name)}
                  placeholder={fromShop || hint}
                  dir={rtl}
                />
              )}
              <small>{fromShop ? `${t(locale, "fiche.inherit")} : ${fromShop}` : hint}</small>
            </label>
          );
        })}
        {step.id === "publier" && (
          <>
            <p>
              <Link href={`/${locale}/vendeur/produits/${id}`}>
                {t(locale, "fiche.payment.link")}
              </Link>
            </p>
            {missing.length > 0 && (
              <ul role="alert">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
            {!editable && <p>{t(locale, "fiche.locked")}</p>}
          </>
        )}
        <button type="submit" disabled={step.id === "publier" && (missing.length > 0 || !editable)}>
          {step.id === "publier"
            ? t(locale, "fiche.submit")
            : n < PSTEPS.length
              ? t(locale, "shop.next")
              : t(locale, "shop.finish")}
        </button>
      </form>
    </main>
  );
}
