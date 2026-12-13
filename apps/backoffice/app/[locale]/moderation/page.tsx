import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { decide } from "./actions";

// File de modération du catalogue (rôle MODÉRATEUR, ADMIN, MANAGER) : produits soumis, acceptation ou refus avec motif.
export const dynamic = "force-dynamic";

export default async function Moderation({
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
  const { data: products } = await client
    .from("products")
    .select("id,name_fr,name_ar,origin,perishable,created_at")
    .eq("status", "submitted")
    .order("created_at", { ascending: true })
    .limit(100);
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "moderation.title")}</h1>
      <p>{t(locale, "moderation.note")}</p>
      {erreur && <p role="alert">{t(locale, "moderation.error")}</p>}
      {(products ?? []).length === 0 && <p>{t(locale, "moderation.empty")}</p>}
      <ul data-testid="moderation-queue">
        {(products ?? []).map((p) => (
          <li key={p.id}>
            <strong>{locale === "ar" && p.name_ar ? p.name_ar : p.name_fr}</strong>
            {p.origin ? ` — ${p.origin}` : ""}
            {p.perishable ? ` — ${t(locale, "pro.stock.perishable")}` : ""}
            <form action={decide} style={{ display: "grid", gap: "var(--space-2)" }}>
              {hidden}
              <input type="hidden" name="product" value={p.id} />
              <input
                name="reason"
                required
                placeholder={t(locale, "moderation.reason")}
                aria-label={t(locale, "moderation.reason")}
              />
              <span>
                <button type="submit" name="decision" value="accept">
                  {t(locale, "moderation.accept")}
                </button>{" "}
                <button type="submit" name="decision" value="reject">
                  {t(locale, "moderation.reject")}
                </button>
              </span>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
