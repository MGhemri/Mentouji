import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { advanceShipment } from "./actions";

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
  return (
    <main>
      <h1 className="mj-title">{t(locale, "logistics.shipments.title")}</h1>
      {erreur && <p role="alert">{t(locale, "logistics.shipments.error")}</p>}
      {(shipments ?? []).length === 0 && <p>{t(locale, "logistics.shipments.empty")}</p>}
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
