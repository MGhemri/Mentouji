import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { answerQuestion } from "./actions";

// Questions des acheteurs sur les produits de la boutique : réponse publique du producteur.
export const dynamic = "force-dynamic";

export default async function Questions({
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
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    redirect(`/${locale}/connexion`);
  const { erreur } = await searchParams;
  const { data: open } = await client
    .from("product_questions")
    .select("id,question,product_id")
    .is("answer", null)
    .order("created_at", { ascending: true })
    .limit(50);
  const ids = (open ?? []).map((q) => q.product_id);
  const { data: products } = ids.length
    ? await client.from("products").select("id,name_fr,name_ar,store_id").in("id", ids)
    : { data: [] };
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "sellerq.title")}</h1>
      <p>{t(locale, "sellerq.note")}</p>
      {erreur && <p role="alert">{t(locale, "sellerq.error")}</p>}
      {(open ?? []).length === 0 && <p>{t(locale, "sellerq.empty")}</p>}
      <ul>
        {(open ?? []).map((q) => {
          const p = products?.find((x) => x.id === q.product_id);
          return (
            <li key={q.id}>
              <strong>{p ? (locale === "ar" && p.name_ar ? p.name_ar : p.name_fr) : ""}</strong> —{" "}
              {q.question}
              <form action={answerQuestion} style={{ display: "grid", gap: "var(--space-2)" }}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="question" value={q.id} />
                <input
                  name="answer"
                  required
                  maxLength={1500}
                  aria-label={t(locale, "sellerq.answer")}
                  placeholder={t(locale, "sellerq.answer")}
                />
                <button type="submit">{t(locale, "sellerq.send")}</button>
              </form>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
