import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { advance, cancel, refuseDelivery } from "./actions";

// Commandes de ma boutique (RLS : store.read) ; les actions exigent store.manage, vérifié en base.
export const dynamic = "force-dynamic";
const NEXT: Record<string, string> = {
  paid_simulated: "preparing",
  preparing: "shipped",
  shipped: "delivered",
};

export default async function VendeurCommandes({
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
  const out = guard(await resolveSession(client), { requireMfa: false });
  if (!out.allow) redirect(`/${locale}/connexion`);
  const { erreur } = await searchParams;
  const { data: stores } = await client.from("stores").select("id");
  const { data: orders } = await client
    .from("orders")
    .select("id,status,total_cents,created_at,payment_method")
    .in(
      "store_id",
      (stores ?? []).map((s) => s.id),
    )
    .order("created_at", { ascending: false })
    .limit(50);
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "46rem" }}>
      <h1 className="mj-title">{t(locale, "sellerorders.title")}</h1>
      {erreur && <p role="alert">{t(locale, "sellerorders.error")}</p>}
      {(orders ?? []).length === 0 && <p>{t(locale, "orders.empty")}</p>}
      <ul data-testid="seller-orders">
        {(orders ?? []).map((o) => (
          <li key={o.id}>
            {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(o.created_at))} —{" "}
            {formatDinar(toCentimes(String(o.total_cents)), intlLocale(locale))} —{" "}
            {t(locale, `orders.status.${o.status}` as never)}
            {NEXT[o.status] && (
              <form action={advance} style={{ display: "inline", marginInlineStart: "0.5rem" }}>
                {hidden}
                <input type="hidden" name="order" value={o.id} />
                <input type="hidden" name="to" value={NEXT[o.status]} />
                <button type="submit">
                  {t(locale, `sellerorders.to.${NEXT[o.status]}` as never)}
                </button>
              </form>
            )}
            {o.status === "shipped" && o.payment_method === "cod" && (
              <form
                action={refuseDelivery}
                style={{ display: "inline", marginInlineStart: "0.5rem" }}
              >
                {hidden}
                <input type="hidden" name="order" value={o.id} />
                <input
                  name="reason"
                  required
                  placeholder={t(locale, "sellerorders.refuse.reason")}
                />
                <button type="submit">{t(locale, "sellerorders.refuse")}</button>
              </form>
            )}
            {["paid_simulated", "awaiting_payment", "preparing"].includes(o.status) && (
              <form action={cancel} style={{ display: "inline", marginInlineStart: "0.5rem" }}>
                {hidden}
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
