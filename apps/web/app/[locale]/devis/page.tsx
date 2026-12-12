import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { acceptQuote, declineQuote, requestQuote } from "./actions";

// Devis de l'organisation professionnelle (RLS). La demande porte sur une offre B2B visible de ce compte.
export const dynamic = "force-dynamic";

export default async function Devis({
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
  const { data: orgs } = await client
    .from("organizations")
    .select("id,name")
    .eq("type", "BUSINESS")
    .eq("status", "validated");
  const { data: offers } = await client
    .from("skus")
    .select("id,code,products(store_id,name_fr)")
    .in("audience", ["b2b", "both"]);
  const { data: quotes } = await client
    .from("quotes")
    .select("id,status,current_version,created_at,quote_versions(version,total_cents,valid_until)")
    .order("created_at", { ascending: false });
  const { data: addresses } = await client.from("buyer_addresses").select("id,label,city");
  type Offer = { id: string; code: string; products: { store_id: string; name_fr: string } };
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "quotes.title")}</h1>
      {erreur && <p role="alert">{t(locale, "quotes.error")}</p>}
      <ul data-testid="quotes">
        {(quotes ?? []).map((q) => {
          const v = (q.quote_versions ?? []).find((x) => x.version === q.current_version);
          return (
            <li key={q.id}>
              {t(locale, `quotes.status.${q.status}` as never)}
              {v
                ? ` — ${formatDinar(toCentimes(String(v.total_cents)), intlLocale(locale))} — ${t(locale, "quotes.validUntil")} ${new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(v.valid_until))}`
                : ""}
              {q.status === "sent" && v && (addresses ?? []).length > 0 && (
                <form action={acceptQuote}>
                  {hidden}
                  <input type="hidden" name="quote" value={q.id} />
                  <input type="hidden" name="version" value={v.version} />
                  <input type="hidden" name="key" value={randomUUID()} />
                  <select name="address">
                    {(addresses ?? []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} — {a.city}
                      </option>
                    ))}
                  </select>
                  <button type="submit">{t(locale, "quotes.accept")}</button>
                </form>
              )}
              {(q.status === "sent" || q.status === "requested") && (
                <form action={declineQuote}>
                  {hidden}
                  <input type="hidden" name="quote" value={q.id} />
                  <button type="submit">{t(locale, "quotes.decline")}</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {(orgs ?? []).length > 0 && (offers ?? []).length > 0 && (
        <>
          <h2>{t(locale, "quotes.request")}</h2>
          <form action={requestQuote} style={{ display: "grid", gap: "var(--space-3)" }}>
            {hidden}
            <label>
              {t(locale, "quotes.org")}
              <select name="org">
                {(orgs ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            {[1, 2, 3].map((i) => (
              <fieldset key={i} style={{ display: "flex", gap: "var(--space-3)" }}>
                <label>
                  {t(locale, "quotes.offer")} {i}
                  <select name={`sku${i}`} defaultValue="">
                    <option value="">—</option>
                    {((offers ?? []) as unknown as Offer[]).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.products.name_fr} ({o.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t(locale, "quotes.qty")} {i}
                  <input name={`qty${i}`} type="number" min={1} required={i === 1} />
                </label>
              </fieldset>
            ))}
            <button type="submit">{t(locale, "quotes.send")}</button>
          </form>
        </>
      )}
    </main>
  );
}
