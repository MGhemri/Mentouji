import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { saveAttribute } from "./actions";

// Attributs par famille de produits (huile, miel, dattes…) : définis ici, repris dans l'assistant de fiche du producteur.
export const dynamic = "force-dynamic";

export default async function Familles({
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
  const { data: cats } = await client
    .from("categories")
    .select("id,name_fr,name_ar")
    .order("name_fr");
  const { data: attrs } = await client
    .from("category_attributes")
    .select("id,category_id,key,label_fr,label_ar,kind,options,required,position")
    .order("position");
  const catName = (id: string) => {
    const c = cats?.find((x) => x.id === id);
    return c ? (locale === "ar" && c.name_ar ? c.name_ar : c.name_fr) : id;
  };
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "families.title")}</h1>
      <p>{t(locale, "families.note")}</p>
      {erreur && <p role="alert">{t(locale, "families.error")}</p>}
      <ul data-testid="families-list">
        {(attrs ?? []).map((a) => (
          <li key={a.id}>
            {catName(a.category_id)} — {locale === "ar" ? a.label_ar : a.label_fr} ({a.key},{" "}
            {a.kind}
            {a.options.length ? `: ${a.options.join(", ")}` : ""}
            {a.required ? `, ${t(locale, "families.required")}` : ""})
          </li>
        ))}
      </ul>
      <h2>{t(locale, "families.add")}</h2>
      <form action={saveAttribute} style={{ display: "grid", gap: "var(--space-2)" }}>
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t(locale, "families.category")}
          <select name="category" required>
            {(cats ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {locale === "ar" && c.name_ar ? c.name_ar : c.name_fr}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "families.key")}
          <input name="key" required pattern="[a-z][a-z0-9_]{1,39}" placeholder="acidite" />
        </label>
        <label>
          {t(locale, "families.label.fr")}
          <input name="label_fr" required maxLength={80} />
        </label>
        <label>
          {t(locale, "families.label.ar")}
          <input name="label_ar" required maxLength={80} dir="rtl" />
        </label>
        <label>
          {t(locale, "families.hint.fr")}
          <input name="hint_fr" maxLength={200} />
        </label>
        <label>
          {t(locale, "families.hint.ar")}
          <input name="hint_ar" maxLength={200} dir="rtl" />
        </label>
        <label>
          {t(locale, "families.kind")}
          <select name="kind" defaultValue="text">
            {["text", "number", "choice", "yesno"].map((k) => (
              <option key={k} value={k}>
                {t(locale, `families.kind.${k}` as never)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "families.options")}
          <input name="options" />
        </label>
        <label>
          <input type="checkbox" name="required" /> {t(locale, "families.required")}
        </label>
        <label>
          {t(locale, "families.position")}
          <input name="position" type="number" min={0} defaultValue={1} />
        </label>
        <label>
          {t(locale, "families.reason")}
          <input name="reason" required />
        </label>
        <button type="submit">{t(locale, "families.save")}</button>
      </form>
    </main>
  );
}
