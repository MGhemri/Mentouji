import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { verify } from "./actions";

// Vérification des producteurs (MODÉRATEUR, ADMIN, MANAGER) : labels sur justificatif et badge « producteur vérifié ».
export const dynamic = "force-dynamic";

export default async function Producteurs({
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
  const { data: profiles } = await client
    .from("store_profiles")
    .select("store_id,labels,labels_verified,producer_verified,wilaya")
    .order("updated_at", { ascending: true })
    .limit(100);
  const ids = (profiles ?? []).map((p) => p.store_id);
  const { data: stores } = ids.length
    ? await client.from("stores").select("id,name").in("id", ids)
    : { data: [] };
  const nameOf = (id: string) => stores?.find((s) => s.id === id)?.name ?? id;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "producers.title")}</h1>
      <p>{t(locale, "producers.note")}</p>
      {erreur && <p role="alert">{t(locale, "producers.error")}</p>}
      {(profiles ?? []).length === 0 && <p>{t(locale, "producers.empty")}</p>}
      <ul data-testid="producers-list">
        {(profiles ?? []).map((p) => (
          <li key={p.store_id}>
            <strong>{nameOf(p.store_id)}</strong>
            {p.wilaya ? ` — ${p.wilaya}` : ""} — {t(locale, "producers.labels")} :{" "}
            {(p.labels ?? []).join(", ") || t(locale, "producers.none")}
            <form action={verify} style={{ display: "grid", gap: "var(--space-2)" }}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="store" value={p.store_id} />
              <label>
                <input type="checkbox" name="labels" defaultChecked={p.labels_verified} />{" "}
                {t(locale, "producers.labels.verified")}
              </label>
              <label>
                <input type="checkbox" name="producer" defaultChecked={p.producer_verified} />{" "}
                {t(locale, "producers.badge")}
              </label>
              <input
                name="reason"
                placeholder={t(locale, "producers.reason")}
                aria-label={t(locale, "producers.reason")}
              />
              <button type="submit">{t(locale, "producers.save")}</button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
