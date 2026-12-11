import { notFound, redirect } from "next/navigation";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { advanceShipment, assignShipment } from "./actions";

// Interface Logistics : les expéditions listées sont celles que la RLS autorise (prestataire concerné, administration).
export const dynamic = "force-dynamic";

const NEXT_STEPS: Record<string, string[]> = {
  assigned: ["picked_up"],
  picked_up: ["in_transit"],
  in_transit: ["delivered", "failed"],
};

export default async function Expeditions({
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
  const { data: shipments } = await client
    .from("shipments")
    .select("id,status,tracking_code,created_at")
    .order("created_at", { ascending: false });
  // Affectation : réservée à l'administration (logistics.configure) ; la base refuse tout autre appel, la RLS limite déjà ce qui est listé.
  const { data: providers } = await client
    .from("logistics_providers")
    .select("id,name")
    .eq("status", "active");
  const assignedIds = (shipments ?? []).length
    ? await client.from("shipments").select("order_id")
    : { data: [] as { order_id: string }[] };
  const taken = new Set((assignedIds.data ?? []).map((x) => x.order_id));
  const { data: ready } = await client
    .from("orders")
    .select("id,total_cents,created_at")
    .eq("status", "preparing")
    .order("created_at");
  const toAssign = (ready ?? []).filter((o) => !taken.has(o.id));
  return (
    <main>
      <h1 className="mj-title">{t(locale, "logistics.shipments.title")}</h1>
      {erreur && <p role="alert">{t(locale, "logistics.shipments.error")}</p>}
      {(shipments ?? []).length === 0 && <p>{t(locale, "logistics.shipments.empty")}</p>}
      {toAssign.length > 0 && (providers ?? []).length > 0 && (
        <form
          action={assignShipment}
          data-testid="assign-form"
          style={{ display: "grid", gap: "var(--space-3)", marginBlockEnd: "var(--space-4)" }}
        >
          <input type="hidden" name="locale" value={locale} />
          <label>
            {t(locale, "logistics.assign.order")}
            <select name="order">
              {toAssign.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id.slice(0, 8)} ·{" "}
                  {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(o.created_at))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, "logistics.assign.provider")}
            <select name="provider">
              {(providers ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, "logistics.assign.reason")}
            <input name="reason" required />
          </label>
          <button type="submit">{t(locale, "logistics.assign.submit")}</button>
        </form>
      )}
      <ul data-testid="shipments">
        {(shipments ?? []).map((s) => (
          <li key={s.id}>
            {s.tracking_code} — {t(locale, `shipment.status.${s.status}` as never)}
            {(NEXT_STEPS[s.status] ?? []).length > 0 && (
              <form action={advanceShipment}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="shipment" value={s.id} />
                <input name="note" placeholder={t(locale, "logistics.shipments.note")} />
                {(NEXT_STEPS[s.status] ?? []).map((n) => (
                  <button key={n} name="to" value={n}>
                    {t(locale, `shipment.status.${n}` as never)}
                  </button>
                ))}
              </form>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
