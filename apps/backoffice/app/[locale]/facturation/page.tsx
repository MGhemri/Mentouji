import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import {
  enforce,
  generate,
  markPaid,
  proposeBilling,
  proposeBusiness,
  setContract,
} from "./actions";

// Facturation mensuelle des vendeurs : contrats, émission, paiements, suspension (valeurs dans la règle versionnée billing.seller).
export const dynamic = "force-dynamic";

export default async function Facturation({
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
  const { data: invoices } = await client
    .from("seller_invoices")
    .select("id,number,organization_id,total_cents,status,due_at,reminder_status")
    .order("issued_at", { ascending: false })
    .limit(100);
  const { data: orgs } = await client.from("organizations").select("id,name").eq("type", "SELLER");
  const name = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "billing.title")}</h1>
      <p>{t(locale, "billing.note")}</p>
      {erreur && <p role="alert">{t(locale, "billing.error")}</p>}
      <form action={proposeBilling}>
        {hidden}
        <button type="submit">{t(locale, "billing.propose")}</button>
      </form>
      <form action={proposeBusiness}>
        {hidden}
        <button type="submit">{t(locale, "billing.propose.business")}</button>
      </form>
      <form action={generate}>
        {hidden}
        <input name="month" type="month" required aria-label={t(locale, "billing.month")} />
        <button type="submit">{t(locale, "billing.generate")}</button>
      </form>
      <form action={enforce}>
        {hidden}
        <button type="submit">{t(locale, "billing.enforce")}</button>
      </form>
      <form action={setContract} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <select name="org" aria-label={t(locale, "billing.org")}>
          {(orgs ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <input name="reference" required placeholder={t(locale, "billing.contract.ref")} />
        <input
          name="signed_on"
          type="date"
          required
          aria-label={t(locale, "billing.contract.date")}
        />
        <label>
          <input type="checkbox" name="active" defaultChecked />{" "}
          {t(locale, "billing.contract.active")}
        </label>
        <button type="submit">{t(locale, "billing.contract.save")}</button>
      </form>
      <ul data-testid="invoices">
        {(invoices ?? []).map((i) => (
          <li key={i.id}>
            {i.number} — {name.get(i.organization_id) ?? ""} —{" "}
            {formatDinar(toCentimes(String(i.total_cents)), intlLocale(locale))} — {i.status} —{" "}
            {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(i.due_at))}
            {i.status === "issued" && (
              <span data-testid="reminder-status">
                {" "}
                —{" "}
                {t(
                  locale,
                  (
                    {
                      queued: "billing.reminder.queued",
                      sent: "billing.reminder.sent",
                      delivered: "billing.reminder.delivered",
                      failed: "billing.reminder.failed",
                    } as const
                  )[i.reminder_status as "queued" | "sent" | "delivered" | "failed"] ??
                    "billing.reminder.none",
                )}
              </span>
            )}
            {i.status === "issued" && (
              <form action={markPaid} style={{ display: "inline", marginInlineStart: "0.5rem" }}>
                {hidden}
                <input type="hidden" name="invoice" value={i.id} />
                <input name="reason" required placeholder={t(locale, "billing.paid.reason")} />
                <button type="submit">{t(locale, "billing.paid")}</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
