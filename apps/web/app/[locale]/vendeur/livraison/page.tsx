import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { saveStorePrices } from "./actions";

// Prix de livraison de ma boutique, par wilaya, pour le public et pour les entreprises. Case vide = je ne livre pas cette wilaya ; 0 = livraison offerte.
// Ces prix ne s'appliquent que si Mentouji ne travaille pas avec une société de livraison (réglage du back-office). Droits : store.manage (base).
export const dynamic = "force-dynamic";

export default async function VendeurLivraison({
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
  const { data: wilayas } = await client
    .from("wilayas")
    .select("code,name_fr,name_ar")
    .order("code");
  const { data: config } = await client.from("delivery_config").select("source").maybeSingle();
  const ids = (stores ?? []).map((s) => s.id);
  const { data: prices } = ids.length
    ? await client
        .from("delivery_prices")
        .select("owner_id,wilaya_code,audience,fee_cents")
        .eq("owner_kind", "store")
        .in("owner_id", ids)
    : { data: [] };
  const dinars = (c: number | string) => String(Number(c) / 100).replace(".", ",");
  const current = (store: string, code: string, aud: string) => {
    const p = (prices ?? []).find(
      (x) => x.owner_id === store && x.wilaya_code === code && x.audience === aud,
    );
    return p ? dinars(p.fee_cents) : "";
  };
  return (
    <main style={{ maxInlineSize: "46rem" }}>
      <h1 className="mj-title">{t(locale, "sellerdelivery.title")}</h1>
      <p>{t(locale, "sellerdelivery.note")}</p>
      {config?.source === "provider" && <p>{t(locale, "sellerdelivery.provider")}</p>}
      {erreur && <p role="alert">{t(locale, "sellerdelivery.error")}</p>}
      {ok && <p role="status">{t(locale, "sellerdelivery.saved")}</p>}
      {(stores ?? []).map((s) => (
        <form key={s.id} action={saveStorePrices} data-testid="delivery-prices">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="store" value={s.id} />
          <h2>{s.name}</h2>
          <table>
            <thead>
              <tr>
                <th>{t(locale, "sellerdelivery.wilaya")}</th>
                <th>{t(locale, "sellerdelivery.public")}</th>
                <th>{t(locale, "sellerdelivery.business")}</th>
              </tr>
            </thead>
            <tbody>
              {(wilayas ?? []).map((w) => (
                <tr key={w.code}>
                  <td>
                    {w.code} — {locale === "ar" ? w.name_ar : w.name_fr}
                  </td>
                  {(["public", "business"] as const).map((aud) => (
                    <td key={aud}>
                      <input
                        name={`fee_${w.code}_${aud}`}
                        defaultValue={current(s.id, w.code, aud)}
                        inputMode="decimal"
                        size={8}
                        aria-label={`${w.name_fr} — ${t(locale, `sellerdelivery.${aud}`)}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <button type="submit">{t(locale, "sellerdelivery.save")}</button>
        </form>
      ))}
      {(stores ?? []).length === 0 && <p>{t(locale, "sellerdelivery.nostore")}</p>}
    </main>
  );
}
