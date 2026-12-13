import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { addProspect, moveProspect, noteProspect } from "./actions";

// CRM commercial : prospects à recruter, étapes et notes. Un commercial ne voit que les siens (RLS), manager et admin voient tout.
export const dynamic = "force-dynamic";
const STAGES = ["new", "contacted", "meeting", "onboarding", "won", "lost"] as const;

export default async function Crm({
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
  const { data: prospects } = await client
    .from("crm_prospects")
    .select("id,name,kind,stage,contact,wilaya_code")
    .order("updated_at", { ascending: false })
    .limit(200);
  const ids = (prospects ?? []).map((p) => p.id);
  const { data: notes } = ids.length
    ? await client
        .from("crm_notes")
        .select("id,prospect_id,body")
        .in("prospect_id", ids)
        .order("id")
    : { data: [] };
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "crm.title")}</h1>
      <p>{t(locale, "crm.note")}</p>
      {erreur && <p role="alert">{t(locale, "crm.error")}</p>}
      <form action={addProspect} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <label>
          {t(locale, "crm.name")}
          <input name="name" required minLength={2} maxLength={150} />
        </label>
        <label>
          {t(locale, "crm.kind")}
          <select name="kind">
            <option value="seller">{t(locale, "crm.kind.seller")}</option>
            <option value="business_buyer">{t(locale, "crm.kind.business_buyer")}</option>
          </select>
        </label>
        <label>
          {t(locale, "crm.contact")}
          <input name="contact" maxLength={300} />
        </label>
        <button type="submit">{t(locale, "crm.add")}</button>
      </form>
      {(prospects ?? []).length === 0 && <p>{t(locale, "crm.empty")}</p>}
      <ul data-testid="crm-prospects">
        {(prospects ?? []).map((p) => (
          <li key={p.id}>
            <strong>{p.name}</strong> — {t(locale, `crm.kind.${p.kind}` as never)} —{" "}
            {t(locale, `crm.stage.${p.stage}` as never)}
            {p.contact ? ` — ${p.contact}` : ""}
            <ul>
              {(notes ?? [])
                .filter((n) => n.prospect_id === p.id)
                .map((n) => (
                  <li key={n.id}>{n.body}</li>
                ))}
            </ul>
            <form action={moveProspect}>
              {hidden}
              <input type="hidden" name="prospect" value={p.id} />
              <select name="stage" defaultValue={p.stage} aria-label={t(locale, "crm.stage")}>
                {STAGES.map((s) => (
                  <option key={s} value={s}>
                    {t(locale, `crm.stage.${s}` as never)}
                  </option>
                ))}
              </select>
              <button type="submit">{t(locale, "crm.move")}</button>
            </form>
            <form action={noteProspect} style={{ display: "grid", gap: "var(--space-2)" }}>
              {hidden}
              <input type="hidden" name="prospect" value={p.id} />
              <input
                name="body"
                required
                maxLength={2000}
                aria-label={t(locale, "crm.notefield")}
                placeholder={t(locale, "crm.notefield")}
              />
              <button type="submit">{t(locale, "crm.noteadd")}</button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
