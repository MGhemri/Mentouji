import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { decideReturn, receiveReturn } from "./actions";

// Retours des commandes de la boutique (RLS : store.read) ; les actions exigent store.manage, vérifié en base.
export const dynamic = "force-dynamic";

export default async function VendeurRetours({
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
  const { data: returns } = await client
    .from("order_returns")
    .select("id,status,reason,order_id")
    .in("status", ["requested", "approved"])
    .order("created_at");
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "returns.seller.title")}</h1>
      {erreur && <p role="alert">{t(locale, "returns.seller.error")}</p>}
      {(returns ?? []).length === 0 && <p>{t(locale, "returns.seller.empty")}</p>}
      <ul data-testid="seller-returns">
        {(returns ?? []).map((r) => (
          <li key={r.id}>
            {t(locale, `orders.return.status.${r.status}` as never)} — {r.reason}
            {r.status === "requested" && (
              <form action={decideReturn}>
                {hidden}
                <input type="hidden" name="return" value={r.id} />
                <input name="reason" placeholder={t(locale, "returns.seller.reason")} />
                <button name="decision" value="accept">
                  {t(locale, "returns.seller.accept")}
                </button>
                <button name="decision" value="reject">
                  {t(locale, "returns.seller.reject")}
                </button>
              </form>
            )}
            {r.status === "approved" && (
              <form action={receiveReturn}>
                {hidden}
                <input type="hidden" name="return" value={r.id} />
                <button type="submit">{t(locale, "returns.seller.receive")}</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
