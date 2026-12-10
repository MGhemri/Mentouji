import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { sendQuote } from "./actions";

// Demandes de devis de la boutique (RLS : store.read). Cette première version traite les demandes à une ligne.
export const dynamic = "force-dynamic";

export default async function VendeurDevis({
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
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { erreur } = await searchParams;
  const { data: quotes } = await client
    .from("quotes")
    .select("id,status,current_version,requested_lines")
    .in("status", ["requested", "sent"])
    .order("created_at");
  type Line = { sku_id: string; qty: number };
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "quotes.seller.title")}</h1>
      {erreur && <p role="alert">{t(locale, "quotes.error")}</p>}
      {(quotes ?? []).length === 0 && <p>{t(locale, "quotes.seller.empty")}</p>}
      <ul data-testid="seller-quotes">
        {(quotes ?? []).map((q) => {
          const lines = q.requested_lines as Line[];
          const first = lines[0];
          return (
            <li key={q.id}>
              {t(locale, `quotes.status.${q.status}` as never)} — {lines.length}{" "}
              {t(locale, "quotes.seller.lines")}
              {lines.length === 1 && first ? (
                <form action={sendQuote}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="quote" value={q.id} />
                  <input type="hidden" name="sku" value={first.sku_id} />
                  <span>× {first.qty}</span>
                  <input
                    name="price"
                    inputMode="decimal"
                    placeholder={t(locale, "seller.sku.price")}
                    required
                  />
                  <input name="days" type="number" min={1} max={90} defaultValue={7} />
                  <button type="submit">{t(locale, "quotes.seller.send")}</button>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
