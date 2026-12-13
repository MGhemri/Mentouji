import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Factures mensuelles de Mentouji à mon organisation (RLS : org.read). Impayée au-delà du délai, le compte est suspendu.
export const dynamic = "force-dynamic";

export default async function VendeurFactures({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { data: invoices } = await client
    .from("seller_invoices")
    .select("id,number,period,total_cents,status,due_at")
    .order("period", { ascending: false });
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "sellerinvoices.title")}</h1>
      <p>{t(locale, "sellerinvoices.note")}</p>
      {(invoices ?? []).length === 0 && <p>{t(locale, "sellerinvoices.empty")}</p>}
      <ul data-testid="seller-invoices">
        {(invoices ?? []).map((i) => (
          <li key={i.id}>
            {i.number} — {formatDinar(toCentimes(String(i.total_cents)), intlLocale(locale))} —{" "}
            {t(locale, `sellerinvoices.status.${i.status}` as never)} —{" "}
            {t(locale, "sellerinvoices.due")}{" "}
            {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(i.due_at))} —{" "}
            <a href={`/${locale}/vendeur/factures/${i.id}/pdf`}>
              {t(locale, "sellerinvoices.pdf")}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
