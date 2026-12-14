import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { saveStep } from "./actions";
import { OriginFields } from "./origin-fields";
import { STEPS } from "./steps";

// Boutique virtuelle : assistant en volets, brouillon enregistré à chaque étape ; les fiches produit reprennent ces données.
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Boutique({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ store?: string; etape?: string; erreur?: string; fini?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const outcome = guard(await resolveSession(client), { requireMfa: false });
  if (!outcome.allow) redirect(`/${locale}/connexion`);
  const sp = await searchParams;
  const { data: mine } = await client
    .from("role_assignments")
    .select("scope_id")
    .eq("user_id", outcome.user.id)
    .eq("role", "SELLER")
    .eq("scope_type", "organization")
    .is("revoked_at", null);
  const orgIds = (mine ?? []).map((r) => r.scope_id).filter((x): x is string => Boolean(x));
  const { data: stores } = orgIds.length
    ? await client.from("stores").select("id,name").in("organization_id", orgIds)
    : { data: [] };
  const store = (stores ?? []).find((s) => s.id === sp.store) ?? (stores ?? [])[0];
  if (!store)
    return (
      <main>
        <p>{t(locale, "seller.products.noStore")}</p>
      </main>
    );
  if (sp.store && !UUID.test(sp.store)) notFound();
  const n = Math.min(Math.max(Number(sp.etape) || 1, 1), STEPS.length);
  const step = STEPS[n - 1]!;
  const { data: profile } = await client
    .from("store_profiles")
    .select("*")
    .eq("store_id", store.id)
    .maybeSingle();
  const { data: priv } = await client
    .from("store_private")
    .select("phone")
    .eq("store_id", store.id)
    .maybeSingle();
  const { data: wilayas } =
    step.id === "origine"
      ? await client.from("wilayas").select("code,name_fr,name_ar").order("code")
      : { data: [] };
  const done: string[] = profile?.steps_done ?? [];
  const value = (name: string): string => {
    if (name === "phone") return priv?.phone ?? "";
    const v = (profile as Record<string, unknown> | null)?.[name];
    return Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v);
  };
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">
        {t(locale, "shop.title")} — {store.name}
      </h1>
      <p>{t(locale, "shop.intro")}</p>
      <progress max={STEPS.length} value={done.length} aria-label={t(locale, "shop.progress")} />
      <p data-testid="shop-progress">
        {t(locale, "shop.step")} {n} / {STEPS.length} — {done.length} / {STEPS.length}{" "}
        {t(locale, "shop.saved")}
      </p>
      <nav aria-label={t(locale, "shop.progress")}>
        <ol
          style={{
            display: "flex",
            gap: "var(--space-2)",
            flexWrap: "wrap",
            listStyle: "none",
            padding: 0,
          }}
        >
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <Link
                href={`/${locale}/vendeur/boutique?store=${store.id}&etape=${i + 1}`}
                aria-current={i + 1 === n ? "step" : undefined}
              >
                {done.includes(s.id) ? "✓ " : ""}
                {t(locale, `shop.step.${s.id}` as never)}
              </Link>
            </li>
          ))}
        </ol>
      </nav>
      {sp.fini && <p role="status">{t(locale, "shop.done")}</p>}
      {sp.erreur && <p role="alert">{t(locale, "shop.error")}</p>}
      <h2>{t(locale, `shop.step.${step.id}` as never)}</h2>
      <p>{t(locale, `shop.help.${step.id}` as never)}</p>
      {step.id === "paiement" ? (
        <p>
          <Link href={`/${locale}/vendeur/paiement`}>{t(locale, "shop.payment.link")}</Link>
        </p>
      ) : null}
      {step.id === "livraison" ? (
        <p>
          <Link href={`/${locale}/vendeur/livraison`}>{t(locale, "sellerdelivery.link")}</Link>
        </p>
      ) : null}
      <form action={saveStep} style={{ display: "grid", gap: "var(--space-3)" }}>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="store" value={store.id} />
        <input type="hidden" name="step" value={step.id} />
        {step.id === "origine" ? (
          <OriginFields
            locale={locale}
            wilayas={wilayas ?? []}
            initialWilaya={value("wilaya")}
            initialCommune={value("commune")}
            labels={{
              wilaya: t(locale, "shop.field.wilaya"),
              commune: t(locale, "shop.field.commune"),
              choose: t(locale, "cart.field.choose"),
              loading: t(locale, "cart.field.loading"),
            }}
          />
        ) : null}
        {step.fields
          .filter((f) => !(step.id === "origine" && (f.name === "wilaya" || f.name === "commune")))
          .map((f) => {
            const label = t(locale, `shop.field.${f.name}` as never);
            const hint = t(locale, `shop.hint.${f.name}` as never);
            const rtl = f.name.endsWith("_ar") ? "rtl" : undefined;
            return (
              <label key={f.name}>
                {label}
                {f.kind === "area" ? (
                  <textarea
                    name={f.name}
                    rows={4}
                    maxLength={f.max}
                    defaultValue={value(f.name)}
                    placeholder={hint}
                    dir={rtl}
                  />
                ) : f.kind === "check" ? (
                  <input type="checkbox" name={f.name} defaultChecked={value(f.name) === "true"} />
                ) : (
                  <input
                    name={f.name}
                    type={f.kind === "number" ? "number" : f.kind === "phone" ? "tel" : "text"}
                    min={f.kind === "number" ? 0 : undefined}
                    max={f.kind === "number" ? 60 : undefined}
                    maxLength={f.kind === "text" ? f.max : undefined}
                    defaultValue={value(f.name)}
                    placeholder={hint}
                    dir={rtl}
                  />
                )}
                <small>{hint}</small>
              </label>
            );
          })}
        {step.id === "identite" && <p>{t(locale, "shop.photos.soon")}</p>}
        <button type="submit">
          {n < STEPS.length ? t(locale, "shop.next") : t(locale, "shop.finish")}
        </button>
      </form>
    </main>
  );
}
