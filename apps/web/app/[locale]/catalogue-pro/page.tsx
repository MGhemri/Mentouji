import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Catalogue professionnel : offres B2B (audience « b2b » ou « both ») visibles de l'organisation validée. Le filtrage est celui de la base (RLS).
// Pas de tarif dégressif ni de quantité minimale : ces paramètres commerciaux restent à définir par Neo (affichés « bientôt »).
export const dynamic = "force-dynamic";

type Offer = {
  id: string;
  code: string;
  unit: string;
  price_cents: number;
  products: { id: string; name_fr: string; name_ar: string | null; origin: string | null };
};

export default async function CataloguePro({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { data } = await client
    .from("skus")
    .select("id,code,unit,price_cents,products(id,name_fr,name_ar,origin)")
    .in("audience", ["b2b", "both"])
    .order("code")
    .limit(100);
  const offers = (data ?? []) as unknown as Offer[];
  return (
    <main style={{ maxInlineSize: "46rem" }}>
      <h1 className="mj-title">{t(locale, "procat.title")}</h1>
      <p>{t(locale, "procat.note")}</p>
      {offers.length === 0 && <p>{t(locale, "procat.empty")}</p>}
      <ul data-testid="pro-catalogue">
        {offers.map((o) => (
          <li key={o.id}>
            <Link href={`/${locale}/catalogue/${o.products.id}`}>
              {locale === "ar" && o.products.name_ar ? o.products.name_ar : o.products.name_fr}
            </Link>{" "}
            — {o.code} ({o.unit}) —{" "}
            {formatDinar(toCentimes(String(o.price_cents)), intlLocale(locale))}
          </li>
        ))}
      </ul>
      <p>
        <Link href={`/${locale}/devis`}>{t(locale, "procat.quote")}</Link>
      </p>
      <p>{t(locale, "procat.soon")}</p>
    </main>
  );
}
