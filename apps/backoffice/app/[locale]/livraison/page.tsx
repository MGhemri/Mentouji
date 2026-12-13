import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { saveProviderPrices, setMode, setSource } from "./actions";

// Livraison payée par l'acheteur : qui fixe les prix par wilaya (société de livraison partenaire, sinon chaque boutique) et activation.
// Aucun montant par défaut. Les prix de la société se saisissent ici ; ceux des boutiques par chaque boutique.
export const dynamic = "force-dynamic";

export default async function Livraison({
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
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const { erreur } = await searchParams;
  const { data: config } = await client
    .from("delivery_config")
    .select("source,provider_id")
    .maybeSingle();
  const { data: providers } = await client
    .from("logistics_providers")
    .select("id,name")
    .eq("status", "active")
    .order("name");
  const { data: mode } = await client
    .from("iam_settings")
    .select("int_value")
    .eq("key", "delivery_fee_mode")
    .maybeSingle();
  const on = mode?.int_value === 1;
  const source = config?.source ?? "store";
  const { data: wilayas } = await client
    .from("wilayas")
    .select("code,name_fr,name_ar")
    .order("code");
  const providerId = config?.provider_id ?? null;
  const { data: prices } =
    source === "provider" && providerId
      ? await client
          .from("delivery_prices")
          .select("wilaya_code,audience,fee_cents")
          .eq("owner_kind", "provider")
          .eq("owner_id", providerId)
      : { data: [] };
  const current = (code: string, aud: string) => {
    const p = (prices ?? []).find((x) => x.wilaya_code === code && x.audience === aud);
    return p ? String(Number(p.fee_cents) / 100).replace(".", ",") : "";
  };
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "delivery.title")}</h1>
      <p>{t(locale, "delivery.note")}</p>
      {erreur && <p role="alert">{t(locale, "delivery.error")}</p>}
      <p data-testid="delivery-status">
        {t(locale, on ? "delivery.mode.on" : "delivery.mode.off")} —{" "}
        {t(locale, source === "provider" ? "delivery.source.provider" : "delivery.source.store")}
      </p>
      <h2>{t(locale, "delivery.source.title")}</h2>
      <form action={setSource} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <label>
          {t(locale, "delivery.source.choose")}
          <select name="source" defaultValue={source}>
            <option value="store">{t(locale, "delivery.source.store")}</option>
            <option value="provider">{t(locale, "delivery.source.provider")}</option>
          </select>
        </label>
        <label>
          {t(locale, "delivery.provider")}
          <select name="provider" defaultValue={providerId ?? ""}>
            <option value="">—</option>
            {(providers ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "delivery.reason")}
          <input name="reason" required />
        </label>
        <button type="submit">{t(locale, "delivery.save")}</button>
      </form>
      <h2>{t(locale, "delivery.mode.title")}</h2>
      <form action={setMode} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <input type="hidden" name="on" value={on ? "0" : "1"} />
        <label>
          {t(locale, "delivery.reason")}
          <input name="reason" required />
        </label>
        <button type="submit">
          {t(locale, on ? "delivery.mode.disable" : "delivery.mode.enable")}
        </button>
      </form>
      {source === "provider" && providerId && (
        <>
          <h2>{t(locale, "delivery.prices.title")}</h2>
          <p>{t(locale, "delivery.prices.note")}</p>
          <form action={saveProviderPrices} data-testid="provider-prices">
            {hidden}
            <input type="hidden" name="provider" value={providerId} />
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
                          defaultValue={current(w.code, aud)}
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
            <button type="submit">{t(locale, "delivery.save")}</button>
          </form>
        </>
      )}
    </main>
  );
}
