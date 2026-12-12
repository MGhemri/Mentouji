import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { adjustStock, savePayment, saveRules, saveSku, submitProduct } from "./actions";
import { PaymentChoices, toChoices } from "../../payment-choices";

// Fiche produit vendeur : SKU et stocks tels que la RLS les expose à ce compte (store.read / store.manage).
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function VendeurProduit({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !UUID.test(id)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { erreur } = await searchParams;
  const { data: product } = await client
    .from("products")
    .select("id,name_fr,name_ar,status,moderation_reason")
    .eq("id", id)
    .maybeSingle();
  if (!product) notFound();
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
  const { data: payRows } = await client
    .from("product_payment_methods")
    .select("method,enabled")
    .eq("product_id", id);
  const { data: storeRows } = await client
    .from("store_payment_methods")
    .select("method,enabled,store_id")
    .eq(
      "store_id",
      (await client.from("products").select("store_id").eq("id", id).maybeSingle()).data
        ?.store_id ?? "",
    );
  const editable = product.status === "draft" || product.status === "rejected";
  const name = locale === "ar" && product.name_ar ? product.name_ar : product.name_fr;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="product" value={id} />
    </>
  );
  return (
    <main style={{ maxInlineSize: "44rem" }}>
      <h1 className="mj-title">{name}</h1>
      <p>
        <Link href={`/${locale}/vendeur/produits/${id}/fiche`}>{t(locale, "fiche.title")}</Link>
      </p>
      <p data-testid="product-status">
        {t(locale, "seller.product.status")} : {product.status}
        {product.moderation_reason ? ` — ${product.moderation_reason}` : ""}
      </p>
      {erreur && <p role="alert">{t(locale, "seller.products.error")}</p>}
      <h2>{t(locale, "sellerpay.choices")}</h2>
      <form
        action={savePayment}
        data-testid="product-payment"
        style={{ display: "grid", gap: "var(--space-3)" }}
      >
        {hidden}
        <PaymentChoices
          locale={locale}
          value={toChoices((payRows ?? []).length > 0 ? (payRows ?? []) : (storeRows ?? []))}
          useStoreOption
          useStore={(payRows ?? []).length === 0}
        />
        <button type="submit">{t(locale, "sellerpay.save")}</button>
      </form>
      <h2>{t(locale, "seller.product.skus")}</h2>
      {(skus ?? []).length === 0 && <p>{t(locale, "seller.product.noSku")}</p>}
      <ul data-testid="seller-skus">
        {(skus ?? []).map((s) => {
          const total = (lots ?? [])
            .filter((l) => l.sku_id === s.id)
            .reduce((n, l) => n + l.quantity_on_hand, 0);
          return (
            <li key={s.id}>
              {s.code} — {formatDinar(toCentimes(String(s.price_cents)), intlLocale(locale))} (
              {s.audience}) — {t(locale, "seller.product.stock")} : {total}
            </li>
          );
        })}
      </ul>
      {editable && (
        <form action={saveSku} style={{ display: "grid", gap: "var(--space-3)" }}>
          {hidden}
          <label>
            {t(locale, "seller.sku.code")}
            <input name="code" required maxLength={40} />
          </label>
          <label>
            {t(locale, "seller.sku.unit")}
            <input name="unit" maxLength={20} defaultValue="unité" />
          </label>
          <label>
            {t(locale, "seller.sku.weight")}
            <input name="weight" type="number" min={1} required />
          </label>
          <label>
            {t(locale, "seller.sku.price")}
            <input name="price" inputMode="decimal" required />
          </label>
          <label>
            {t(locale, "seller.sku.audience")}
            <select name="audience" defaultValue="b2c">
              <option value="b2c">B2C</option>
              <option value="b2b">B2B</option>
              <option value="both">B2C + B2B</option>
            </select>
          </label>
          <button type="submit">{t(locale, "seller.sku.save")}</button>
        </form>
      )}
      {editable && (skus ?? []).length > 0 && (
        <>
          <h2>{t(locale, "seller.rules.title")}</h2>
          <form action={saveRules} style={{ display: "grid", gap: "var(--space-3)" }}>
            {hidden}
            <label>
              SKU
              <select name="sku">
                {(skus ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t(locale, "seller.rules.moq")}
              <input name="moq" type="number" min={1} defaultValue={1} required />
            </label>
            <label>
              {t(locale, "seller.rules.pack")}
              <input name="pack" type="number" min={1} defaultValue={1} required />
            </label>
            {[1, 2, 3].map((i) => (
              <fieldset key={i}>
                <legend>
                  {t(locale, "seller.rules.tier")} {i}
                </legend>
                <input
                  name={`min${i}`}
                  type="number"
                  min={1}
                  placeholder={t(locale, "seller.rules.min")}
                />
                <input
                  name={`max${i}`}
                  type="number"
                  min={1}
                  placeholder={t(locale, "seller.rules.max")}
                />
                <input
                  name={`price${i}`}
                  inputMode="decimal"
                  placeholder={t(locale, "seller.sku.price")}
                />
              </fieldset>
            ))}
            <button type="submit">{t(locale, "seller.rules.save")}</button>
          </form>
        </>
      )}
      {(skus ?? []).length > 0 && (
        <>
          <h2>{t(locale, "seller.product.stock")}</h2>
          <form action={adjustStock} style={{ display: "grid", gap: "var(--space-3)" }}>
            {hidden}
            <label>
              SKU
              <select name="sku">
                {(skus ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t(locale, "seller.stock.lot")}
              <input name="lot" required maxLength={40} />
            </label>
            <label>
              {t(locale, "seller.stock.delta")}
              <input name="delta" type="number" required />
            </label>
            <label>
              {t(locale, "seller.stock.bestBefore")}
              <input name="best_before" type="date" />
            </label>
            <label>
              {t(locale, "seller.stock.reason")}
              <input name="reason" required minLength={2} />
            </label>
            <button type="submit">{t(locale, "seller.stock.apply")}</button>
          </form>
        </>
      )}
      {editable && (skus ?? []).length > 0 && (
        <form action={submitProduct}>
          {hidden}
          <button type="submit">{t(locale, "seller.product.submit")}</button>
        </form>
      )}
    </main>
  );
}
