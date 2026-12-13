import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { saveBand, saveZone } from "./actions";

// Barème de livraison : zones de wilayas et tranches de poids. Aucun montant par défaut ; saisie réservée à la configuration.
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
  const { data: zones } = await client
    .from("delivery_zones")
    .select("id,name,wilayas")
    .order("name");
  const { data: bands } = await client
    .from("delivery_fee_bands")
    .select("zone_id,weight_from_g,weight_to_g,fee_cents")
    .order("weight_from_g");
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "delivery.title")}</h1>
      <p>{t(locale, "delivery.note")}</p>
      {erreur && <p role="alert">{t(locale, "delivery.error")}</p>}
      {(zones ?? []).length === 0 && <p>{t(locale, "delivery.empty")}</p>}
      <ul data-testid="delivery-zones">
        {(zones ?? []).map((z) => (
          <li key={z.id}>
            <strong>{z.name}</strong> — {z.wilayas.join(", ")}
            <ul>
              {(bands ?? [])
                .filter((b) => b.zone_id === z.id)
                .map((b) => (
                  <li key={b.weight_from_g}>
                    {b.weight_from_g}–{b.weight_to_g} g :{" "}
                    {formatDinar(toCentimes(String(b.fee_cents)), intlLocale(locale))}
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
      <h2>{t(locale, "delivery.zone.add")}</h2>
      <form action={saveZone} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <label>
          {t(locale, "delivery.zone.name")}
          <input name="name" required maxLength={80} />
        </label>
        <label>
          {t(locale, "delivery.zone.wilayas")}
          <input name="wilayas" required />
        </label>
        <label>
          <input type="checkbox" name="active" defaultChecked /> {t(locale, "delivery.zone.active")}
        </label>
        <label>
          {t(locale, "delivery.reason")}
          <input name="reason" required />
        </label>
        <button type="submit">{t(locale, "delivery.save")}</button>
      </form>
      <h2>{t(locale, "delivery.band.add")}</h2>
      <form action={saveBand} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <label>
          {t(locale, "delivery.band.zone")}
          <select name="zone" required>
            {(zones ?? []).map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "delivery.band.from")}
          <input name="from" type="number" min={0} required />
        </label>
        <label>
          {t(locale, "delivery.band.to")}
          <input name="to" type="number" min={1} required />
        </label>
        <label>
          {t(locale, "delivery.band.fee")}
          <input name="fee_da" inputMode="decimal" required />
        </label>
        <label>
          {t(locale, "delivery.reason")}
          <input name="reason" required />
        </label>
        <button type="submit">{t(locale, "delivery.save")}</button>
      </form>
    </main>
  );
}
