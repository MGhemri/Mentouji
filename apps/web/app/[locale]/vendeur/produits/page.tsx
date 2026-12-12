import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { createProduct } from "./actions";
import { PaymentChoices } from "../payment-choices";

// Espace vendeur : les produits visibles et les boutiques proposées sont ceux que la RLS autorise à ce compte.
export const dynamic = "force-dynamic";

export default async function VendeurProduits({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const outcome = guard(await resolveSession(client), { requireMfa: false });
  if (!outcome.allow) redirect(`/${locale}/connexion`);
  const { erreur } = await searchParams;
  // Les boutiques actives sont publiques (RLS) : on ne propose que celles des organisations où ce compte a le rôle vendeur.
  const { data: mine } = await client
    .from("role_assignments")
    .select("scope_id")
    .eq("user_id", outcome.user.id)
    .eq("role", "SELLER")
    .eq("scope_type", "organization")
    .is("revoked_at", null);
  const orgIds = (mine ?? []).map((r) => r.scope_id).filter((x): x is string => Boolean(x));
  const { data: stores } = orgIds.length
    ? await client.from("stores").select("id,name").in("organization_id", orgIds)
    : { data: [] };
  const { data: categories } = await client
    .from("categories")
    .select("id,name_fr,name_ar")
    .eq("active", true);
  const { data: products } = await client
    .from("products")
    .select("id,name_fr,name_ar,status")
    .order("created_at", { ascending: false });
  const label = (c: { name_fr: string; name_ar: string | null }) =>
    locale === "ar" && c.name_ar ? c.name_ar : c.name_fr;
  return (
    <main style={{ maxInlineSize: "40rem" }}>
      <h1 className="mj-title">{t(locale, "seller.products.title")}</h1>
      {erreur && <p role="alert">{t(locale, "seller.products.error")}</p>}
      {(stores ?? []).length === 0 ? (
        <p>{t(locale, "seller.products.noStore")}</p>
      ) : (
        <form action={createProduct} style={{ display: "grid", gap: "var(--space-3)" }}>
          <input type="hidden" name="locale" value={locale} />
          <label>
            {t(locale, "seller.products.store")}
            <select name="store" required>
              {(stores ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, "seller.products.category")}
            <select name="category" required>
              {(categories ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {label(c)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, "seller.products.nameFr")}
            <input name="name_fr" required minLength={2} maxLength={120} />
          </label>
          <label>
            {t(locale, "seller.products.nameAr")}
            <input name="name_ar" maxLength={120} dir="rtl" />
          </label>
          <PaymentChoices
            locale={locale}
            value={{ cod: false, card: false, baridimob: false }}
            useStoreOption
            useStore
          />
          <button type="submit">{t(locale, "seller.products.create")}</button>
        </form>
      )}
      <ul data-testid="seller-products">
        {(products ?? []).map((p) => (
          <li key={p.id}>
            <Link href={`/${locale}/vendeur/produits/${p.id}`}>{label(p)}</Link> — {p.status}
          </li>
        ))}
      </ul>
    </main>
  );
}
