import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Audit financier en lecture seule (rôle COMPTABLE, ADMIN) : écritures du mois (factures vendeurs) et journal des opérations financières.
// Les droits (accounting.export / accounting.journal) et l'MFA sont vérifiés par la base ; l'export est lui-même journalisé.
export const dynamic = "force-dynamic";

type Entry = {
  number: string;
  kind: string;
  organization_id: string;
  amount_cents: number;
  vat_cents: number;
  total_cents: number;
  status: string;
  issued_at: string;
  due_at: string;
  paid_at: string | null;
};
type Journal = {
  created_at: string;
  action: string;
  target_type: string;
  reason: string | null;
};

const monthOf = (raw: string | undefined) => {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(raw ?? "");
  if (m) return `${m[1]}-${m[2]}`;
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export default async function Comptabilite({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ mois?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const mois = monthOf((await searchParams).mois);
  const from = new Date(`${mois}-01T00:00:00Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const [exp, jr] = await Promise.all([
    client.rpc("accounting_export", { p_period: `${mois}-01` }),
    client.rpc("accounting_journal", { p_from: from.toISOString(), p_to: to.toISOString() }),
  ]);
  const denied = Boolean(exp.error) && Boolean(jr.error);
  const entries = (Array.isArray(exp.data) ? exp.data : []) as Entry[];
  const journal = (Array.isArray(jr.data) ? jr.data : []) as Journal[];
  const money = (c: number) => formatDinar(toCentimes(String(c)), intlLocale(locale));
  const day = (iso: string) => new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(iso));
  const total = entries.reduce((s, e) => s + Number(e.total_cents), 0);
  return (
    <main style={{ maxInlineSize: "60rem" }}>
      <h1 className="mj-title">{t(locale, "accounting.title")}</h1>
      <p>{t(locale, "accounting.note")}</p>
      <form method="get">
        <input
          name="mois"
          type="month"
          defaultValue={mois}
          aria-label={t(locale, "billing.month")}
        />
        <button type="submit">{t(locale, "accounting.show")}</button>
      </form>
      {denied ? (
        <p role="alert">{t(locale, "accounting.denied")}</p>
      ) : (
        <>
          <h2 className="mj-title">{t(locale, "accounting.entries")}</h2>
          {entries.length === 0 ? (
            <p>{t(locale, "accounting.none")}</p>
          ) : (
            <table data-testid="accounting-entries">
              <thead>
                <tr>
                  <th>{t(locale, "accounting.col.number")}</th>
                  <th>{t(locale, "accounting.col.ht")}</th>
                  <th>{t(locale, "accounting.col.vat")}</th>
                  <th>{t(locale, "accounting.col.ttc")}</th>
                  <th>{t(locale, "accounting.col.status")}</th>
                  <th>{t(locale, "accounting.col.due")}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.number}>
                    <td>{e.number}</td>
                    <td>{money(e.amount_cents)}</td>
                    <td>{money(e.vat_cents)}</td>
                    <td>{money(e.total_cents)}</td>
                    <td>{t(locale, `sellerinvoices.status.${e.status}` as never)}</td>
                    <td>{day(e.due_at)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={3}>{t(locale, "accounting.total")}</th>
                  <td colSpan={3}>{money(total)}</td>
                </tr>
              </tfoot>
            </table>
          )}
          <h2 className="mj-title">{t(locale, "accounting.journal")}</h2>
          {journal.length === 0 ? (
            <p>{t(locale, "accounting.none")}</p>
          ) : (
            <ul data-testid="accounting-journal">
              {journal.map((j, i) => (
                <li key={`${j.created_at}-${i}`}>
                  {day(j.created_at)} — {j.action}
                  {j.reason ? ` — ${j.reason}` : ""}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
