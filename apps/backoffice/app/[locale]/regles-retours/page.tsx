import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { draftRule, proposeDefaults, proposePaymentDefaults, setRuleStatus } from "./actions";

// Règles de retour (orders.returns) : valeurs usuelles proposées, À FAIRE VALIDER PAR L'AVOCAT avant l'ouverture.
export const dynamic = "force-dynamic";

const NEXT: Record<string, string[]> = {
  draft: ["active", "retired"],
  validated: ["active", "retired"],
  active: ["retired"],
};

export default async function ReglesRetours({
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
  const { data: rules } = await client
    .from("config_rule_versions")
    .select("version,scope,status,params,reason")
    .eq("rule_key", "orders.returns")
    .order("version", { ascending: false });
  const { data: payRules } = await client
    .from("config_rule_versions")
    .select("version,scope,status,params")
    .eq("rule_key", "orders.payment")
    .order("version", { ascending: false });
  // Aperçu de l'effet d'une publication : version remplacée et paramètres modifiés (publication directe, journalisée).
  const previews = new Map<
    string,
    { replaces: { version: number } | null; changed_params: string[]; conflict: boolean }
  >();
  for (const [key, list] of [
    ["orders.returns", rules],
    ["orders.payment", payRules],
  ] as const) {
    for (const r of (list ?? []).filter((x) => x.status === "draft")) {
      const { data } = await client.rpc("config_preview", { p_key: key, p_version: r.version });
      if (data) previews.set(`${key}:${r.version}`, data as never);
    }
  }
  const preview = (key: string, version: number) => {
    const p = previews.get(`${key}:${version}`);
    if (!p) return null;
    return (
      <small data-testid="rule-preview" style={{ display: "block" }}>
        {t(locale, "returnrules.preview")}{" "}
        {p.replaces
          ? `v${p.replaces.version} → ${p.changed_params.join(", ") || "—"}${p.conflict ? ` (${t(locale, "returnrules.preview.conflict")})` : ""}`
          : t(locale, "returnrules.preview.none")}
      </small>
    );
  };
  const kinds = ["change_of_mind", "defect", "not_as_described"];
  return (
    <main style={{ maxInlineSize: "48rem" }}>
      <h1 className="mj-title">{t(locale, "returnrules.title")}</h1>
      <p>{t(locale, "returnrules.legal")}</p>
      {erreur && <p role="alert">{t(locale, "returnrules.error")}</p>}
      {(rules ?? []).length === 0 && (
        <form action={proposeDefaults}>
          <input type="hidden" name="locale" value={locale} />
          <button type="submit">{t(locale, "returnrules.propose")}</button>
        </form>
      )}
      <ul data-testid="return-rules">
        {(rules ?? []).map((r) => (
          <li key={r.version}>
            v{r.version} — {r.scope} — {r.status} — {JSON.stringify(r.params)}
            {preview("orders.returns", r.version)}
            {(NEXT[r.status] ?? []).map((to) => (
              <form
                key={to}
                action={setRuleStatus}
                style={{ display: "inline", marginInlineStart: "0.5rem" }}
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="version" value={r.version} />
                <input type="hidden" name="to" value={to} />
                <button type="submit">{t(locale, `returnrules.to.${to}` as never)}</button>
              </form>
            ))}
          </li>
        ))}
      </ul>
      <h2>{t(locale, "returnrules.payment.title")}</h2>
      <p>{t(locale, "returnrules.payment.note")}</p>
      {(payRules ?? []).length === 0 && (
        <form action={proposePaymentDefaults}>
          <input type="hidden" name="locale" value={locale} />
          <button type="submit">{t(locale, "returnrules.propose")}</button>
        </form>
      )}
      <ul data-testid="payment-rules">
        {(payRules ?? []).map((r) => (
          <li key={r.version}>
            v{r.version} — {r.status} — {JSON.stringify(r.params)}
            {preview("orders.payment", r.version)}
            {(NEXT[r.status] ?? []).map((to) => (
              <form
                key={to}
                action={setRuleStatus}
                style={{ display: "inline", marginInlineStart: "0.5rem" }}
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="key" value="orders.payment" />
                <input type="hidden" name="version" value={r.version} />
                <input type="hidden" name="to" value={to} />
                <button type="submit">{t(locale, `returnrules.to.${to}` as never)}</button>
              </form>
            ))}
          </li>
        ))}
      </ul>
      <form action={draftRule} style={{ display: "grid", gap: "var(--space-3)" }}>
        <input type="hidden" name="locale" value={locale} />
        <select name="scope" aria-label={t(locale, "returnrules.scope")}>
          <option value="b2c">B2C</option>
          <option value="b2b">B2B</option>
          <option value="global">global</option>
        </select>
        <input
          name="window_days"
          type="number"
          min={1}
          defaultValue={7}
          aria-label={t(locale, "returnrules.days")}
        />
        {kinds.map((k) => (
          <label key={k}>
            <input type="checkbox" name="kinds" value={k} defaultChecked={k !== "change_of_mind"} />{" "}
            {t(locale, `orders.return.kind.${k}` as never)}
          </label>
        ))}
        <input name="reason" placeholder={t(locale, "returnrules.reason")} />
        <button type="submit">{t(locale, "returnrules.draft")}</button>
      </form>
    </main>
  );
}
