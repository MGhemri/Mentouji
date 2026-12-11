import Link from "next/link";
import { notFound } from "next/navigation";
import { isLocale, t, otherLocale } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Catalogue public : seuls les produits actifs de boutiques actives d'organisations validées sont lisibles (RLS) ;
// l'audience B2C/B2B des SKU est filtrée par la base selon le compte (aucun filtrage côté client n'est une protection).
export const dynamic = "force-dynamic";

const escapeLike = (s: string) =>
  s
    .replace(/[\\%_,()]/g, " ")
    .trim()
    .slice(0, 60);

export default async function Catalogue({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { q } = await searchParams;
  const term = q ? escapeLike(q) : "";
  let products: {
    id: string;
    name_fr: string;
    name_ar: string | null;
    origin: string | null;
    store_id: string;
  }[] = [];
  let unavailable = false;
  if (!readPublicEnv()) unavailable = true;
  else {
    const client = await serverSupabaseFromRequest();
    let query = client
      .from("products")
      .select("id,name_fr,name_ar,origin,store_id")
      .order("name_fr")
      .limit(50);
    if (term) query = query.or(`name_fr.ilike.%${term}%,name_ar.ilike.%${term}%`);
    const { data, error } = await query;
    if (error) unavailable = true;
    else {
      // Boutiques mises en avant (option payante des producteurs) d'abord, puis ordre alphabétique.
      const { data: featured } = await client.rpc("featured_store_ids");
      const top = new Set((featured ?? []) as unknown as string[]);
      products = [...(data ?? [])].sort(
        (a, b) => Number(top.has(b.store_id)) - Number(top.has(a.store_id)),
      );
    }
  }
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
        <LocaleSwitch locale={locale} href={`/${otherLocale(locale)}/catalogue`} />
      </header>
      <h1 className="mj-title">{t(locale, "catalog.title")}</h1>
      <form method="get" role="search" style={{ display: "flex", gap: "var(--space-3)" }}>
        <label style={{ flex: 1 }}>
          {t(locale, "catalog.search")}
          <input
            name="q"
            defaultValue={term}
            maxLength={60}
            style={{ display: "block", inlineSize: "100%" }}
          />
        </label>
        <button className="mj-btn mj-btn--primary" type="submit" style={{ alignSelf: "end" }}>
          {t(locale, "catalog.search.submit")}
        </button>
      </form>
      {unavailable ? <p role="status">{t(locale, "catalog.unavailable")}</p> : null}
      {!unavailable && products.length === 0 ? (
        <p role="status">{t(locale, "catalog.empty")}</p>
      ) : null}
      <ul>
        {products.map((p) => (
          <li key={p.id}>
            <Link href={`/${locale}/catalogue/${p.id}`}>
              {locale === "ar" && p.name_ar ? p.name_ar : p.name_fr}
            </Link>
            {p.origin ? ` — ${p.origin}` : ""}
          </li>
        ))}
      </ul>
    </main>
  );
}
