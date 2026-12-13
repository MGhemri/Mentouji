import { notFound } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t, otherLocale } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";
import { setItem } from "../../panier/actions";
import { askQuestion, submitReview } from "./actions";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Produit({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ erreur?: string; merci?: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !UUID.test(id) || !readPublicEnv()) notFound();
  const client = await serverSupabaseFromRequest();
  const { data: p } = await client
    .from("products")
    .select("id,name_fr,name_ar,description_fr,description_ar,origin")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();
  const { data: skus } = await client
    .from("skus")
    .select("id,code,unit,net_weight_g,price_cents")
    .eq("product_id", id)
    .order("code");
  const sp = await searchParams;
  const { data: details } = await client
    .from("product_details")
    .select("*")
    .eq("product_id", id)
    .maybeSingle();
  const { data: shop } = await client
    .from("products")
    .select("store_id")
    .eq("id", id)
    .maybeSingle();
  const { data: profile } = shop
    ? await client.from("store_profiles").select("*").eq("store_id", shop.store_id).maybeSingle()
    : { data: null };
  const { data: photos } = await client
    .from("product_photos")
    .select("id,kind,storage_path")
    .eq("product_id", id)
    .order("position");
  const { data: reviews } = await client
    .from("product_reviews")
    .select("id,rating,body,created_at")
    .eq("product_id", id)
    .order("created_at", { ascending: false })
    .limit(20);
  const { data: questions } = await client
    .from("product_questions")
    .select("id,question,answer")
    .eq("product_id", id)
    .order("created_at", { ascending: false })
    .limit(20);
  const baseUrl = readPublicEnv()?.url ?? "";
  const pick = (fr: unknown, ar: unknown) => String((locale === "ar" && ar ? ar : fr) ?? "") || "";
  const average =
    (reviews ?? []).length > 0
      ? ((reviews ?? []).reduce((a, r) => a + r.rating, 0) / (reviews ?? []).length).toFixed(1)
      : null;
  const name = locale === "ar" && p.name_ar ? p.name_ar : p.name_fr;
  const description = locale === "ar" && p.description_ar ? p.description_ar : p.description_fr;
  return (
    <main>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-4)",
        }}
      >
        <BrandLogo logo="public" locale={locale} width={160} />
        <LocaleSwitch locale={locale} href={`/${otherLocale(locale)}/catalogue/${id}`} />
      </header>
      <h1 className="mj-title">{name}</h1>
      {p.origin ? <p>{p.origin}</p> : null}
      {description ? <p>{description}</p> : null}
      {(photos ?? []).length > 0 && (
        <ul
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
                alt={name}
                width={160}
                height={160}
                style={{ objectFit: "cover" }}
              />
            </li>
          ))}
        </ul>
      )}
      {profile?.producer_verified && (
        <p data-testid="verified-badge">✓ {t(locale, "product.verified")}</p>
      )}
      {details?.tagline_fr || details?.tagline_ar ? (
        <p>
          <em>{pick(details?.tagline_fr, details?.tagline_ar)}</em>
        </p>
      ) : null}
      {(details || profile) && (
        <section aria-label={t(locale, "product.passport")}>
          <h2>{t(locale, "product.passport")}</h2>
          <dl>
            {[
              [
                "product.passport.origin",
                [details?.origin_place, profile?.place, profile?.wilaya].filter(Boolean).join(", "),
              ],
              [
                "product.passport.knowhow",
                pick(
                  details?.know_how_fr ?? profile?.know_how_fr,
                  details?.know_how_ar ?? profile?.know_how_ar,
                ),
              ],
              [
                "product.passport.season",
                pick(
                  details?.season_fr ?? profile?.season_fr,
                  details?.season_ar ?? profile?.season_ar,
                ),
              ],
              [
                "product.passport.labels",
                (profile?.labels ?? []).join(", ") +
                  (profile?.labels_verified && (profile?.labels ?? []).length
                    ? ` (${t(locale, "product.passport.labelsVerified")})`
                    : ""),
              ],
              [
                "product.passport.ingredients",
                pick(details?.ingredients_fr, details?.ingredients_ar),
              ],
              [
                "product.passport.allergens",
                details?.allergens_none
                  ? t(locale, "product.passport.none")
                  : (details?.allergens ?? []).join(", "),
              ],
              ["product.passport.storage", pick(details?.storage_fr, details?.storage_ar)],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{t(locale, k as never)}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
        </section>
      )}
      <h2>{t(locale, "catalog.offers")}</h2>
      {(skus ?? []).length === 0 ? <p>{t(locale, "catalog.noOffer")}</p> : null}
      <ul>
        {(skus ?? []).map((s) => (
          <li key={s.id as string}>
            {String(s.code)} — {String(s.unit)}
            {s.net_weight_g ? ` (${s.net_weight_g} g)` : ""} —{" "}
            <strong>{formatDinar(toCentimes(String(s.price_cents)), intlLocale(locale))}</strong>
            <form
              action={setItem}
              style={{ display: "inline", marginInlineStart: "var(--space-3)" }}
            >
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="sku" value={String(s.id)} />
              <input type="hidden" name="quantity" value="1" />
              <button type="submit">{t(locale, "cart.add")}</button>
            </form>
          </li>
        ))}
      </ul>
      <section aria-label={t(locale, "product.reviews")}>
        <h2>
          {t(locale, "product.reviews")}
          {average ? ` — ${average}/5 (${(reviews ?? []).length})` : ""}
        </h2>
        {sp.merci === "avis" && <p role="status">{t(locale, "product.reviews.thanks")}</p>}
        {sp.erreur === "avis" && <p role="alert">{t(locale, "product.reviews.error")}</p>}
        {(reviews ?? []).length === 0 && <p>{t(locale, "product.reviews.none")}</p>}
        <ul>
          {(reviews ?? []).map((r) => (
            <li key={r.id}>
              {"★".repeat(r.rating)} — {r.body}
            </li>
          ))}
        </ul>
        <form action={submitReview} style={{ display: "grid", gap: "var(--space-2)" }}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="product" value={id} />
          <label>
            {t(locale, "product.reviews.rating")}
            <select name="rating" defaultValue="5">
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, "product.reviews.body")}
            <textarea name="body" rows={3} required minLength={3} maxLength={1500} />
          </label>
          <small>{t(locale, "product.reviews.rule")}</small>
          <button type="submit">{t(locale, "product.reviews.send")}</button>
        </form>
      </section>
      <section aria-label={t(locale, "product.qa")}>
        <h2>{t(locale, "product.qa")}</h2>
        {sp.merci === "question" && <p role="status">{t(locale, "product.qa.thanks")}</p>}
        {sp.erreur === "question" && <p role="alert">{t(locale, "product.qa.error")}</p>}
        <ul>
          {(questions ?? []).map((q) => (
            <li key={q.id}>
              <strong>{q.question}</strong>
              <br />
              {q.answer ?? t(locale, "product.qa.pending")}
            </li>
          ))}
        </ul>
        <form action={askQuestion} style={{ display: "grid", gap: "var(--space-2)" }}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="product" value={id} />
          <label>
            {t(locale, "product.qa.ask")}
            <input name="question" required minLength={3} maxLength={500} />
          </label>
          <button type="submit">{t(locale, "product.qa.send")}</button>
        </form>
      </section>
    </main>
  );
}
