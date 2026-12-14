import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { cancelOrder, reorderOrder, requestReturn, uploadProof } from "./actions";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Suivi des commandes de l'acheteur (RLS : les siennes uniquement).
export const dynamic = "force-dynamic";

// PostgREST renvoie un objet (relation un-à-un) ou un tableau selon le schéma : on normalise.
const returnsOf = (v: unknown): { status: string }[] =>
  (Array.isArray(v) ? v : v ? [v] : []) as { status: string }[];

export default async function Commandes({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { locale } = await params;
  const { erreur } = await searchParams;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const out = guard(await resolveSession(client), { requireMfa: false });
  if (!out.allow) redirect(`/${locale}/connexion`);
  const { data: orders } = await client
    .from("orders")
    .select("id,status,total_cents,created_at,payment_due_at,deposit_cents,order_returns(status)")
    .eq("buyer_id", out.user.id)
    .order("created_at", { ascending: false });
  return (
    <main style={{ maxInlineSize: "40rem" }}>
      <h1 className="mj-title">{t(locale, "orders.title")}</h1>
      {erreur === "retour" && <p role="alert">{t(locale, "orders.return.error")}</p>}
      {erreur === "preuve" && <p role="alert">{t(locale, "orders.proof.error")}</p>}
      {erreur === "reprise" && <p role="alert">{t(locale, "orders.reorder.error")}</p>}
      {erreur && erreur !== "retour" && erreur !== "preuve" && erreur !== "reprise" && (
        <p role="alert">{t(locale, "orders.cancel.error")}</p>
      )}
      {(orders ?? []).length === 0 && <p>{t(locale, "orders.empty")}</p>}
      <ul data-testid="orders">
        {(orders ?? []).map((o) => (
          <li key={o.id}>
            {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(o.created_at))} —{" "}
            {formatDinar(toCentimes(String(o.total_cents)), intlLocale(locale))} —{" "}
            {t(locale, `orders.status.${o.status}` as never)}
            {o.status === "delivered" && returnsOf(o.order_returns).length === 0 && (
              <form
                action={requestReturn}
                style={{ display: "inline", marginInlineStart: "0.5rem" }}
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="order" value={o.id} />
                <select name="kind" aria-label={t(locale, "orders.return.kind")}>
                  <option value="change_of_mind">
                    {t(locale, "orders.return.kind.change_of_mind")}
                  </option>
                  <option value="defect">{t(locale, "orders.return.kind.defect")}</option>
                  <option value="not_as_described">
                    {t(locale, "orders.return.kind.not_as_described")}
                  </option>
                </select>
                <input name="reason" required placeholder={t(locale, "orders.return.reason")} />
                <button type="submit">{t(locale, "orders.return.request")}</button>
              </form>
            )}
            {returnsOf(o.order_returns).map((r, i) => (
              <span key={i}> — {t(locale, `orders.return.status.${r.status}` as never)}</span>
            ))}
            {o.status === "awaiting_payment" && (
              <form
                action={uploadProof}
                encType="multipart/form-data"
                data-testid="proof-form"
                style={{ display: "block" }}
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="order" value={o.id} />
                <p>
                  {t(locale, "orders.proof.due")} :{" "}
                  {o.payment_due_at
                    ? new Intl.DateTimeFormat(intlLocale(locale), {
                        dateStyle: "short",
                        timeStyle: "short",
                      }).format(new Date(o.payment_due_at))
                    : ""}
                </p>
                <input
                  name="file"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  required
                  aria-label={t(locale, "orders.proof.file")}
                />
                <button type="submit">{t(locale, "orders.proof.send")}</button>
              </form>
            )}
            <form action={reorderOrder} style={{ display: "inline", marginInlineStart: "0.5rem" }}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="order" value={o.id} />
              <button type="submit">{t(locale, "orders.reorder")}</button>
            </form>
            {(o.status === "paid_simulated" || o.status === "awaiting_payment") && (
              <form action={cancelOrder} style={{ display: "inline", marginInlineStart: "0.5rem" }}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="order" value={o.id} />
                <button type="submit">{t(locale, "orders.cancel")}</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
