import { notFound, redirect } from "next/navigation";
import { compareOffers, formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { awardRfq, closeRfq, publishRfq, respondRfq } from "./actions";

// Appels d'offres : l'organisation professionnelle publie un besoin ; les boutiques répondent ; l'acheteur attribue ou clôt (RLS).
export const dynamic = "force-dynamic";

export default async function AppelsOffres({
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
  const { data: stores } = await client.from("stores").select("id,name").eq("status", "active");
  const { data: rfqs } = await client
    .from("rfqs")
    .select("id,buyer_org_id,title,details,quantity,unit,deadline,status,awarded_response")
    .order("created_at", { ascending: false })
    .limit(50);
  const { data: responses } = await client
    .from("rfq_responses")
    .select("id,rfq_id,store_id,unit_price_cents,lead_time_days,note");
  const mine = new Set((orgs ?? []).map((o) => o.id));
  const hidden = <input type="hidden" name="locale" value={locale} />;
  const money = (c: number) => formatDinar(toCentimes(String(c)), intlLocale(locale));
  return (
    <main style={{ maxInlineSize: "46rem" }}>
      <h1 className="mj-title">{t(locale, "rfq.title")}</h1>
      <p>{t(locale, "rfq.note")}</p>
      {erreur && <p role="alert">{t(locale, "rfq.error")}</p>}
      {(rfqs ?? []).length === 0 && <p>{t(locale, "rfq.empty")}</p>}
      <ul data-testid="rfqs">
        {(rfqs ?? []).map((r) => {
          const own = mine.has(r.buyer_org_id);
          const rs = (responses ?? []).filter((x) => x.rfq_id === r.id);
          return (
            <li key={r.id}>
              <strong>{r.title}</strong> — {r.quantity} {r.unit} —{" "}
              {t(locale, `rfq.status.${r.status}` as never)}
              {r.details ? <p>{r.details}</p> : null}
              {own && rs.length >= 2 ? (
                <table data-testid="rfq-compare">
                  <caption>{t(locale, "rfq.compare")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t(locale, "rfq.store")}</th>
                      <th scope="col">{t(locale, "rfq.price")}</th>
                      <th scope="col">{t(locale, "rfq.total")}</th>
                      <th scope="col">{t(locale, "rfq.lead")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareOffers(
                      rs.map((x) => ({
                        id: x.id,
                        storeId: x.store_id,
                        unitPriceCents: String(x.unit_price_cents),
                        leadTimeDays: x.lead_time_days,
                      })),
                      r.quantity,
                    ).map((c) => (
                      <tr key={c.id}>
                        <th scope="row">
                          {(stores ?? []).find((s) => s.id === c.storeId)?.name ?? ""}
                        </th>
                        <td>
                          {formatDinar(BigInt(c.unitPriceCents), intlLocale(locale))}
                          {c.cheapest ? ` — ${t(locale, "rfq.cheapest")}` : ""}
                        </td>
                        <td>{formatDinar(BigInt(c.totalCents), intlLocale(locale))}</td>
                        <td>
                          {c.leadTimeDays} {t(locale, "rfq.days")}
                          {c.fastest ? ` — ${t(locale, "rfq.fastest")}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              <ul>
                {rs.map((x) => (
                  <li key={x.id}>
                    {(stores ?? []).find((s) => s.id === x.store_id)?.name ?? ""} —{" "}
                    {money(x.unit_price_cents)} / {r.unit} — {x.lead_time_days}{" "}
                    {t(locale, "rfq.days")}
                    {x.note ? ` — ${x.note}` : ""}
                    {r.awarded_response === x.id ? ` ✓ ${t(locale, "rfq.awarded")}` : ""}
                    {own && r.status === "open" && (
                      <form action={awardRfq} style={{ display: "inline" }}>
                        {hidden}
                        <input type="hidden" name="rfq" value={r.id} />
                        <input type="hidden" name="response" value={x.id} />
                        <button type="submit">{t(locale, "rfq.award")}</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
              {own && r.status === "open" && (
                <form action={closeRfq}>
                  {hidden}
                  <input type="hidden" name="rfq" value={r.id} />
                  <button type="submit">{t(locale, "rfq.close")}</button>
                </form>
              )}
              {!own && r.status === "open" && (stores ?? []).length > 0 && (
                <form action={respondRfq} style={{ display: "grid", gap: "var(--space-2)" }}>
                  {hidden}
                  <input type="hidden" name="rfq" value={r.id} />
                  <label>
                    {t(locale, "rfq.store")}
                    <select name="store">
                      {(stores ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t(locale, "rfq.price")}
                    <input name="price" inputMode="decimal" required />
                  </label>
                  <label>
                    {t(locale, "rfq.lead")}
                    <input name="lead" type="number" min={0} max={365} required />
                  </label>
                  <label>
                    {t(locale, "rfq.noteField")}
                    <input name="note" maxLength={1000} />
                  </label>
                  <button type="submit">{t(locale, "rfq.respond")}</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {(orgs ?? []).length > 0 && (
        <>
          <h2>{t(locale, "rfq.publish")}</h2>
          <form action={publishRfq} style={{ display: "grid", gap: "var(--space-2)" }}>
            {hidden}
            <label>
              {t(locale, "rfq.org")}
              <select name="org">
                {(orgs ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t(locale, "rfq.titleField")}
              <input name="title" required minLength={3} maxLength={120} />
            </label>
            <label>
              {t(locale, "rfq.details")}
              <textarea name="details" rows={3} maxLength={2000} />
            </label>
            <label>
              {t(locale, "rfq.quantity")}
              <input name="quantity" type="number" min={1} required />
            </label>
            <label>
              {t(locale, "rfq.unit")}
              <input name="unit" required maxLength={20} />
            </label>
            <label>
              {t(locale, "rfq.deadline")}
              <input name="deadline" type="date" required />
            </label>
            <button type="submit">{t(locale, "rfq.publishButton")}</button>
          </form>
        </>
      )}
    </main>
  );
}
