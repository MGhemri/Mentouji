import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { setClientRate, setFloors } from "./actions";

// Taux B2B par client. Les taux généraux (coût de service, commission B2B réduite, mise en avant) restent dans /reglages.
// Administrateur et manager : tous les clients. Commercial : ses dossiers affectés, jamais sous la marge minimale du manager (vérifié par la base).
export const dynamic = "force-dynamic";

export default async function TarifsB2B({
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
  const { data: floors } = await client
    .from("b2b_floors")
    .select("service_fee_min_percent,commission_min_percent")
    .maybeSingle();
  const { data: orgs } = await client
    .from("organizations")
    .select("id,name,type")
    .in("type", ["BUSINESS", "SELLER"])
    .eq("status", "validated")
    .order("name")
    .limit(200);
  const { data: terms } = await client
    .from("b2b_client_terms")
    .select("organization_id,service_fee_percent,b2b_commission_percent");
  const rate = (id: string, type: string) => {
    const x = (terms ?? []).find((r) => r.organization_id === id);
    const v = type === "BUSINESS" ? x?.service_fee_percent : x?.b2b_commission_percent;
    return v === null || v === undefined ? "" : String(v).replace(".", ",");
  };
  const hidden = <input type="hidden" name="locale" value={locale} />;
  const shown = (v: number | null | undefined) =>
    v === null || v === undefined ? t(locale, "b2bterms.notset") : `${v} %`;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "b2bterms.title")}</h1>
      <p>{t(locale, "b2bterms.note")}</p>
      {erreur && <p role="alert">{t(locale, "b2bterms.error")}</p>}
      <h2>{t(locale, "b2bterms.floor.title")}</h2>
      <p data-testid="b2b-floors">
        {t(locale, "b2bterms.floor.service")} : {shown(floors?.service_fee_min_percent)} —{" "}
        {t(locale, "b2bterms.floor.commission")} : {shown(floors?.commission_min_percent)}
      </p>
      <form action={setFloors} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <label>
          {t(locale, "b2bterms.floor.service")} (%)
          <input name="service_min" inputMode="decimal" />
        </label>
        <label>
          {t(locale, "b2bterms.floor.commission")} (%)
          <input name="commission_min" inputMode="decimal" />
        </label>
        <label>
          {t(locale, "b2bterms.reason")}
          <input name="reason" required />
        </label>
        <button type="submit">{t(locale, "b2bterms.floor.save")}</button>
      </form>
      <h2>{t(locale, "b2bterms.clients")}</h2>
      {(orgs ?? []).length === 0 && <p>{t(locale, "b2bterms.empty")}</p>}
      <ul data-testid="b2b-clients">
        {(orgs ?? []).map((o) => (
          <li key={o.id}>
            <strong>{o.name}</strong> —{" "}
            {t(locale, o.type === "BUSINESS" ? "b2bterms.kind.business" : "b2bterms.kind.seller")}
            <form action={setClientRate} style={{ display: "grid", gap: "var(--space-2)" }}>
              {hidden}
              <input type="hidden" name="org" value={o.id} />
              <label>
                {t(locale, "b2bterms.rate")} (%)
                <input name="percent" defaultValue={rate(o.id, o.type)} inputMode="decimal" />
              </label>
              <label>
                {t(locale, "b2bterms.reason")}
                <input name="reason" required />
              </label>
              <button type="submit">{t(locale, "b2bterms.save")}</button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
