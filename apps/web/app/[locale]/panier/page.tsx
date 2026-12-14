import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { AddressFields } from "./address-fields";
import { addAddress, checkout, setItem } from "./actions";

// Panier : lu sous RLS (le sien uniquement). Le paiement est SIMULÉ : aucun encaissement réel.
export const dynamic = "force-dynamic";

export default async function Panier({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string; repris?: string; ignores?: string; lignes?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { erreur, repris, ignores, lignes } = await searchParams;
  // Détail des lignes non reprises : valeur reçue par l'URL, donc décodée et validée avant affichage (texte seulement).
  const skippedLines: { sku: string; reason: string }[] = (() => {
    if (!lignes) return [];
    try {
      const v: unknown = JSON.parse(Buffer.from(lignes, "base64url").toString("utf8"));
      return Array.isArray(v)
        ? v
            .filter(
              (x): x is { sku: string; reason: string } =>
                typeof x?.sku === "string" && typeof x?.reason === "string",
            )
            .slice(0, 30)
        : [];
    } catch {
      return [];
    }
  })();
  const { data: items } = await client
    .from("cart_items")
    .select("sku_id,quantity,skus(code,price_cents,products(name_fr,name_ar))");
  const { data: wilayas } = await client
    .from("wilayas")
    .select("code,name_fr,name_ar")
    .order("code");
  const { data: addresses } = await client.from("buyer_addresses").select("id,label,city");
  type Row = {
    sku_id: string;
    quantity: number;
    skus: {
      code: string;
      price_cents: number;
      products: { name_fr: string; name_ar: string | null };
    };
  };
  const rows = (items ?? []) as unknown as Row[];
  // Frais de livraison (à la charge de l'acheteur) par adresse, calculés par la base ; null = wilaya non livrée.
  const quotes: { id: string; label: string; fee: bigint | null }[] = [];
  let feesOn = false;
  if (rows.length > 0)
    for (const a of addresses ?? []) {
      const { data: q } = await client.rpc("cart_delivery_quote", { p_address: a.id });
      const r = q as unknown as { enabled: boolean; stores: { fee_cents: number | null }[] } | null;
      if (!r) continue;
      feesOn = r.enabled;
      quotes.push({
        id: a.id,
        label: `${a.label} — ${a.city}`,
        fee: r.stores.some((x) => x.fee_cents === null)
          ? null
          : r.stores.reduce((n, x) => n + BigInt(x.fee_cents ?? 0), 0n),
      });
    }
  const total = rows.reduce((n, r) => n + BigInt(r.skus.price_cents) * BigInt(r.quantity), 0n);
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "40rem" }}>
      <h1 className="mj-title">{t(locale, "cart.title")}</h1>
      {repris !== undefined && (
        <>
          <p role={Number(ignores) > 0 ? "alert" : "status"}>
            {t(locale, "cart.reorder.result")} {Number(repris) || 0} —{" "}
            {t(locale, "cart.reorder.skipped")} {Number(ignores) || 0}
          </p>
          {skippedLines.length > 0 && (
            <ul data-testid="reorder-skipped">
              {skippedLines.map((x) => (
                <li key={x.sku}>
                  {x.sku} — {x.reason}
                </li>
              ))}
            </ul>
          )}
          {Number(ignores) > skippedLines.length && skippedLines.length > 0 && (
            <p>{t(locale, "cart.reorder.more")}</p>
          )}
        </>
      )}
      {erreur && (
        <p role="alert">{t(locale, erreur === "2" ? "cart.error.singleStore" : "cart.error")}</p>
      )}
      {rows.length === 0 ? (
        <p>{t(locale, "cart.empty")}</p>
      ) : (
        <ul data-testid="cart-items">
          {rows.map((r) => (
            <li key={r.sku_id}>
              {locale === "ar" && r.skus.products.name_ar
                ? r.skus.products.name_ar
                : r.skus.products.name_fr}{" "}
              ({r.skus.code}) ×{" "}
              <form action={setItem} style={{ display: "inline" }}>
                {hidden}
                <input type="hidden" name="sku" value={r.sku_id} />
                <input name="quantity" type="number" min={0} max={999} defaultValue={r.quantity} />
                <button type="submit">{t(locale, "cart.update")}</button>
              </form>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <>
          <p>
            <strong>
              {t(locale, "cart.total")} : {formatDinar(toCentimes(total), intlLocale(locale))}
            </strong>
          </p>
          {feesOn && quotes.length > 0 && (
            <ul data-testid="delivery-quotes">
              {quotes.map((q) => (
                <li key={q.id}>
                  {q.label} : {t(locale, "cart.delivery")}{" "}
                  {q.fee === null
                    ? t(locale, "cart.delivery.none")
                    : `${formatDinar(toCentimes(q.fee), intlLocale(locale))} — ${t(locale, "cart.payable")} ${formatDinar(toCentimes(total + q.fee), intlLocale(locale))}`}
                </li>
              ))}
            </ul>
          )}
          <p>{t(locale, "cart.simulated")}</p>
          {(addresses ?? []).length > 0 && (
            <form action={checkout}>
              {hidden}
              <input type="hidden" name="key" value={randomUUID()} />
              <label>
                {t(locale, "cart.address")}
                <select name="address">
                  {(addresses ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} — {a.city}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t(locale, "pay.method")}
                <select name="method">
                  <option value="">{t(locale, "pay.method.simulated")}</option>
                  {["cod", "card_cib", "baridimob"].map((m) => (
                    <option key={m} value={m}>
                      {t(locale, `pay.method.${m}` as never)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit">{t(locale, "cart.checkout")}</button>
            </form>
          )}
        </>
      )}
      <h2>{t(locale, "cart.newAddress")}</h2>
      <form action={addAddress} style={{ display: "grid", gap: "var(--space-3)" }}>
        {hidden}
        {(["label", "recipient", "line1"] as const).map((f) => (
          <label key={f}>
            {t(locale, `cart.field.${f}`)}
            <input name={f} required maxLength={200} />
          </label>
        ))}
        <AddressFields
          locale={locale}
          wilayas={wilayas ?? []}
          labels={{
            wilaya: t(locale, "cart.field.wilaya"),
            commune: t(locale, "cart.field.city"),
            city: t(locale, "cart.field.city"),
            choose: t(locale, "cart.field.choose"),
            loading: t(locale, "cart.field.loading"),
          }}
        />
        <button type="submit">{t(locale, "cart.addAddress")}</button>
      </form>
    </main>
  );
}
