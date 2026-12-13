import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { setDeposit, setPerishable, setProductChoices, setStoreChoices } from "./actions";
import { PaymentChoices, toChoices } from "../payment-choices";

// Paiement côté vendeur : modes de la boutique, acompte, produits périssables. Les droits sont vérifiés par la base (store.manage).
export const dynamic = "force-dynamic";

export default async function VendeurPaiement({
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
  const outcome = guard(await resolveSession(client), { requireMfa: false });
  if (!outcome.allow) redirect(`/${locale}/connexion`);
  const { erreur } = await searchParams;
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
  const storeIds = (stores ?? []).map((s) => s.id);
  const { data: methods } = storeIds.length
    ? await client
        .from("store_payment_methods")
        .select("store_id,method,enabled")
        .in("store_id", storeIds)
    : { data: [] };
  const { data: policies } = storeIds.length
    ? await client
        .from("store_payment_policy")
        .select("store_id,deposit_percent")
        .in("store_id", storeIds)
    : { data: [] };
  const { data: products } = storeIds.length
    ? await client
        .from("products")
        .select("id,name_fr,store_id,perishable")
        .in("store_id", storeIds)
        .order("created_at")
    : { data: [] };
  const productIds = (products ?? []).map((p) => p.id);
  const { data: productMethods } = productIds.length
    ? await client
        .from("product_payment_methods")
        .select("product_id,method,enabled")
        .in("product_id", productIds)
    : { data: [] };
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "46rem" }}>
      <h1 className="mj-title">{t(locale, "sellerpay.title")}</h1>
      <p>{t(locale, "sellerpay.note")}</p>
      {erreur && <p role="alert">{t(locale, "sellerpay.error")}</p>}
      {(stores ?? []).map((s) => (
        <section key={s.id} data-testid="seller-payment">
          <h2>{s.name}</h2>
          <form action={setStoreChoices} data-testid="store-choices">
            {hidden}
            <input type="hidden" name="store" value={s.id} />
            <PaymentChoices
              locale={locale}
              value={toChoices((methods ?? []).filter((x) => x.store_id === s.id))}
            />
            <button type="submit">{t(locale, "sellerpay.save")}</button>
          </form>
          <form action={setDeposit}>
            {hidden}
            <input type="hidden" name="store" value={s.id} />
            <label>
              {t(locale, "sellerpay.deposit")}
              <input
                name="percent"
                type="number"
                min={1}
                max={99}
                defaultValue={
                  (policies ?? []).find((p) => p.store_id === s.id)?.deposit_percent ?? ""
                }
              />
            </label>
            <button type="submit">{t(locale, "sellerpay.save")}</button>
          </form>
          <h3>{t(locale, "sellerpay.products")}</h3>
          <ul>
            {(products ?? [])
              .filter((p) => p.store_id === s.id)
              .map((p) => (
                <li key={p.id}>
                  <form action={setPerishable}>
                    {hidden}
                    <input type="hidden" name="product" value={p.id} />
                    <label>
                      <input type="checkbox" name="perishable" defaultChecked={p.perishable} />{" "}
                      {p.name_fr} — {t(locale, "sellerpay.perishable")}
                    </label>
                    <button type="submit">{t(locale, "sellerpay.save")}</button>
                  </form>
                  <form action={setProductChoices}>
                    {hidden}
                    <input type="hidden" name="product" value={p.id} />
                    {(() => {
                      const mine = (productMethods ?? []).filter((x) => x.product_id === p.id);
                      return (
                        <PaymentChoices
                          locale={locale}
                          value={toChoices(mine)}
                          useStoreOption
                          useStore={mine.length === 0}
                        />
                      );
                    })()}
                    <button type="submit">{t(locale, "sellerpay.save")}</button>
                  </form>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
