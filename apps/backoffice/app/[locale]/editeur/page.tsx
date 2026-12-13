import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { saveField } from "./actions";

// Informations de l'éditeur figurant sur les factures : aucune valeur dans le code, modifiables par l'administration seule.
export const dynamic = "force-dynamic";
const ORDER = [
  "legal_name",
  "legal_form",
  "address",
  "nif",
  "nis",
  "rc",
  "tax_article",
  "vat_regime",
  "vat_rate",
];

export default async function Editeur({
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
  const { data } = await client.from("publisher_info").select("key,value");
  const values = new Map((data ?? []).map((r) => [r.key, r.value]));
  return (
    <main style={{ maxInlineSize: "40rem" }}>
      <h1 className="mj-title">{t(locale, "publisher.title")}</h1>
      <p>{t(locale, "publisher.note")}</p>
      {erreur && <p role="alert">{t(locale, "publisher.error")}</p>}
      <ul data-testid="publisher-fields">
        {ORDER.map((k) => (
          <li key={k}>
            <form action={saveField} style={{ display: "grid", gap: "var(--space-2)" }}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="key" value={k} />
              <label>
                {t(locale, `publisher.${k}` as never)}
                <input name="value" defaultValue={values.get(k) ?? ""} />
              </label>
              <input name="reason" placeholder={t(locale, "publisher.reason")} />
              <button type="submit">{t(locale, "publisher.save")}</button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
