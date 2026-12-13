import { notFound, redirect } from "next/navigation";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { buyFeatured } from "./actions";

// Option payante de mise en avant (producteurs) : le prix vient de la règle billing.featured, « à fixer » par Neo.
export const dynamic = "force-dynamic";

export default async function MiseEnAvant({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const outcome = guard(await resolveSession(client), { requireMfa: false });
  if (!outcome.allow) redirect(`/${locale}/connexion`);
  const { erreur, ok } = await searchParams;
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
  const storeIds = (stores ?? []).map((s) => s.id);
  const { data: periods } = storeIds.length
    ? await client
        .from("store_featured")
        .select("store_id,starts_on,ends_on")
        .in("store_id", storeIds)
        .order("ends_on", { ascending: false })
    : { data: [] };
  const fmt = (d: string) => new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(d));
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "featured.title")}</h1>
      <p>{t(locale, "featured.note")}</p>
      {erreur && <p role="alert">{t(locale, "featured.error")}</p>}
      {ok && <p role="status">{t(locale, "featured.ok")}</p>}
      {(stores ?? []).map((s) => (
        <section key={s.id} data-testid="featured-store">
          <h2>{s.name}</h2>
          <ul>
            {(periods ?? [])
              .filter((p) => p.store_id === s.id)
              .map((p) => (
                <li key={`${p.starts_on}`}>
                  {fmt(p.starts_on)} → {fmt(p.ends_on)}
                </li>
              ))}
          </ul>
          <form action={buyFeatured} style={{ display: "flex", gap: "var(--space-3)" }}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="store" value={s.id} />
            <label>
              {t(locale, "featured.months")}
              <input name="months" type="number" min={1} max={12} defaultValue={1} />
            </label>
            <button type="submit">{t(locale, "featured.buy")}</button>
          </form>
        </section>
      ))}
    </main>
  );
}
