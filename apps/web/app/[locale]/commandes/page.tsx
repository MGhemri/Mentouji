import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Suivi des commandes de l'acheteur (RLS : les siennes uniquement).
export const dynamic = "force-dynamic";

export default async function Commandes({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const out = guard(await resolveSession(client), { requireMfa: false });
  if (!out.allow) redirect(`/${locale}/connexion`);
  const { data: orders } = await client
    .from("orders")
    .select("id,status,total_cents,created_at")
    .eq("buyer_id", out.user.id)
    .order("created_at", { ascending: false });
  return (
    <main style={{ maxInlineSize: "40rem" }}>
      <h1 className="mj-title">{t(locale, "orders.title")}</h1>
      {(orders ?? []).length === 0 && <p>{t(locale, "orders.empty")}</p>}
      <ul data-testid="orders">
        {(orders ?? []).map((o) => (
          <li key={o.id}>
            {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(o.created_at))} —{" "}
            {formatDinar(toCentimes(String(o.total_cents)), intlLocale(locale))} —{" "}
            {t(locale, `orders.status.${o.status}` as never)}
          </li>
        ))}
      </ul>
    </main>
  );
}
