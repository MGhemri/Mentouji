import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { reportIncident, resolveIncident } from "./actions";

// Incidents de livraison : signalement (prestataire, acheteur) et résolution (administration logistique).
export const dynamic = "force-dynamic";
const KINDS = [
  "recipient_absent",
  "wrong_address",
  "damaged",
  "delayed",
  "refused",
  "other",
] as const;

export default async function Incidents({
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
  const { data: incidents } = await client
    .from("shipment_incidents")
    .select("id,shipment_id,kind,description,status,resolution,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const { data: shipments } = await client
    .from("shipments")
    .select("id,tracking_code")
    .order("created_at", { ascending: false })
    .limit(100);
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "incidents.title")}</h1>
      <p>{t(locale, "incidents.note")}</p>
      {erreur && <p role="alert">{t(locale, "incidents.error")}</p>}
      {(incidents ?? []).length === 0 && <p>{t(locale, "incidents.empty")}</p>}
      <ul data-testid="incidents-list">
        {(incidents ?? []).map((i) => (
          <li key={i.id}>
            <strong>{t(locale, `incidents.kind.${i.kind}` as never)}</strong> —{" "}
            {shipments?.find((s) => s.id === i.shipment_id)?.tracking_code ?? i.shipment_id} —{" "}
            {i.description}
            {i.status === "resolved" ? (
              <p>
                {t(locale, "incidents.resolved")} : {i.resolution}
              </p>
            ) : (
              <form action={resolveIncident} style={{ display: "grid", gap: "var(--space-2)" }}>
                {hidden}
                <input type="hidden" name="incident" value={i.id} />
                <input
                  name="resolution"
                  required
                  placeholder={t(locale, "incidents.resolution")}
                  aria-label={t(locale, "incidents.resolution")}
                />
                <button type="submit">{t(locale, "incidents.resolve")}</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <h2>{t(locale, "incidents.report")}</h2>
      <form action={reportIncident} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <label>
          {t(locale, "incidents.shipment")}
          <select name="shipment" required>
            {(shipments ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.tracking_code}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "incidents.kind")}
          <select name="kind">
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(locale, `incidents.kind.${k}` as never)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "incidents.description")}
          <textarea name="description" rows={3} required minLength={3} maxLength={1000} />
        </label>
        <button type="submit">{t(locale, "incidents.send")}</button>
      </form>
    </main>
  );
}
