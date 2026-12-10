import { notFound } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t, otherLocale } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";
import { setItem } from "../../panier/actions";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Produit({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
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
    </main>
  );
}
