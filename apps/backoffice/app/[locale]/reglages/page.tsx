import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { discard, publish, rollback, saveDraft } from "./actions";
import { GROUPS } from "./fields";

// Réglages commerciaux (commissions, coût de service B2B, mise en avant, délais, paiement) : saisie, aperçu, publication
// directe par l'administrateur ou le manager, journal et retour arrière. Les droits sont vérifiés par la base.
export const dynamic = "force-dynamic";

type Preview = {
  version: number;
  params: Record<string, unknown>;
  replaces: { version: number; params: Record<string, unknown> } | null;
  changed_params: string[];
};

const show = (v: unknown) => (v === null || v === undefined ? "—" : String(v));

export default async function Reglages({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string; apercu?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  const { erreur, ok, apercu } = await searchParams;
  const [pKey, pVer] = (apercu ?? "").split(":");
  const { data: versions } = await client
    .from("config_rule_versions")
    .select("rule_key,version,status,params,created_at")
    .in(
      "rule_key",
      GROUPS.map((g) => g.key),
    )
    .order("version", { ascending: false });
  let preview: Preview | null = null;
  if (pKey && pVer && GROUPS.some((g) => g.key === pKey)) {
    const { data } = await client.rpc("config_preview", { p_key: pKey, p_version: Number(pVer) });
    preview = (data as Preview | null) ?? null;
  }
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "settings.title")}</h1>
      <p>{t(locale, "settings.note")}</p>
      {erreur && <p role="alert">{t(locale, "settings.error")}</p>}
      {ok && <p role="status">{t(locale, "settings.ok")}</p>}
      {preview && pKey && (
        <section data-testid="settings-preview" aria-label={t(locale, "settings.preview")}>
          <h2>{t(locale, "settings.preview")}</h2>
          <p>
            {t(locale, `settings.group.${pKey}` as never)} — v{preview.version}
          </p>
          <ul>
            {Object.keys(preview.params).map((k) => (
              <li key={k}>
                {t(locale, `settings.field.${k}` as never)} : {show(preview.replaces?.params[k])} →{" "}
                <strong>{show(preview.params[k])}</strong>
                {preview.changed_params.includes(k) ? " *" : ""}
              </li>
            ))}
          </ul>
          <form action={publish} style={{ display: "inline" }}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="key" value={pKey} />
            <input type="hidden" name="version" value={preview.version} />
            <input name="reason" placeholder={t(locale, "settings.reason")} />
            <button type="submit">{t(locale, "settings.publish")}</button>
          </form>
          <form action={discard} style={{ display: "inline", marginInlineStart: "0.5rem" }}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="key" value={pKey} />
            <input type="hidden" name="version" value={preview.version} />
            <button type="submit">{t(locale, "settings.discard")}</button>
          </form>
        </section>
      )}
      {GROUPS.map((g) => {
        const mine = (versions ?? []).filter((v) => v.rule_key === g.key);
        const current = (mine.find((v) => v.status === "active") ?? mine[0])?.params as
          Record<string, unknown> | undefined;
        return (
          <section key={g.key} data-testid={`settings-${g.key}`}>
            <h2>{t(locale, `settings.group.${g.key}` as never)}</h2>
            <form action={saveDraft} style={{ display: "grid", gap: "var(--space-3)" }}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="key" value={g.key} />
              {g.fields.map((f) => (
                <label key={f.name}>
                  {t(locale, `settings.field.${f.name}` as never)}
                  {f.kind === "percent" ? " (%)" : f.kind === "cents" ? " (centimes)" : ""}
                  <input
                    name={f.name}
                    inputMode="decimal"
                    defaultValue={current?.[f.name] == null ? "" : String(current[f.name])}
                    placeholder={f.nullable ? t(locale, "settings.tofix") : undefined}
                  />
                </label>
              ))}
              <input name="reason" placeholder={t(locale, "settings.reason")} />
              <button type="submit">{t(locale, "settings.preview.action")}</button>
            </form>
            <details>
              <summary>{t(locale, "settings.history")}</summary>
              <ul>
                {mine.slice(0, 8).map((v) => (
                  <li key={v.version}>
                    v{v.version} — {v.status} — {JSON.stringify(v.params)}
                    {v.status !== "draft" && (
                      <form
                        action={rollback}
                        style={{ display: "inline", marginInlineStart: "0.5rem" }}
                      >
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="key" value={g.key} />
                        <input type="hidden" name="version" value={v.version} />
                        <button type="submit">{t(locale, "settings.rollback")}</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </section>
        );
      })}
    </main>
  );
}
