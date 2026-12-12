import { notFound, redirect } from "next/navigation";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { publish } from "./actions";

// Documents juridiques (rôle JURISTE, ADMIN) : versions publiées (immuables) et publication d'une nouvelle version avec son texte.
export const dynamic = "force-dynamic";
const KINDS = ["cgu", "cgv", "seller_contract", "business_contract", "privacy"] as const;

export default async function Juridique({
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
  const { data: docs } = await client
    .from("legal_documents")
    .select("id,kind,version,locale,title,published_at,reason")
    .order("published_at", { ascending: false })
    .limit(100);
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "legal.title")}</h1>
      <p>{t(locale, "legal.note")}</p>
      {erreur && <p role="alert">{t(locale, "legal.error")}</p>}
      <form action={publish} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <select name="kind" aria-label={t(locale, "legal.kind")}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(locale, `legal.kind.${k}` as never)}
            </option>
          ))}
        </select>
        <select name="doc_locale" aria-label={t(locale, "legal.locale")}>
          <option value="fr">Français</option>
          <option value="ar">العربية</option>
        </select>
        <input name="title" required placeholder={t(locale, "legal.doc.title")} />
        <textarea name="content" required rows={12} placeholder={t(locale, "legal.content")} />
        <input name="reason" required placeholder={t(locale, "legal.reason")} />
        <button type="submit">{t(locale, "legal.publish")}</button>
      </form>
      <h2 className="mj-title">{t(locale, "legal.versions")}</h2>
      <ul data-testid="legal-versions">
        {(docs ?? []).map((d) => (
          <li key={d.id}>
            {t(locale, `legal.kind.${d.kind}` as never)} ({d.locale}) v{d.version} — {d.title} —{" "}
            {new Intl.DateTimeFormat(intlLocale(locale)).format(new Date(d.published_at))} —{" "}
            {d.reason}
          </li>
        ))}
      </ul>
    </main>
  );
}
