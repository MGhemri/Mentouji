import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { hide } from "./actions";

// Modération des avis et des questions (MODÉRATEUR, ADMIN, MANAGER) : masquage avec motif, journalisé.
export const dynamic = "force-dynamic";

export default async function Avis({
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
  const { data: reviews } = await client
    .from("product_reviews")
    .select("id,rating,body")
    .order("created_at", { ascending: false })
    .limit(50);
  const { data: questions } = await client
    .from("product_questions")
    .select("id,question,answer")
    .order("created_at", { ascending: false })
    .limit(50);
  const row = (kind: string, id: string, text: string) => (
    <li key={id}>
      {text}
      <form action={hide} style={{ display: "grid", gap: "var(--space-2)" }}>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={id} />
        <input
          name="reason"
          required
          placeholder={t(locale, "feedback.reason")}
          aria-label={t(locale, "feedback.reason")}
        />
        <button type="submit">{t(locale, "feedback.hide")}</button>
      </form>
    </li>
  );
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "feedback.title")}</h1>
      <p>{t(locale, "feedback.note")}</p>
      {erreur && <p role="alert">{t(locale, "feedback.error")}</p>}
      <h2>{t(locale, "feedback.reviews")}</h2>
      <ul data-testid="feedback-reviews">
        {(reviews ?? []).map((r) => row("review", r.id, `${"★".repeat(r.rating)} — ${r.body}`))}
      </ul>
      <h2>{t(locale, "feedback.questions")}</h2>
      <ul data-testid="feedback-questions">
        {(questions ?? []).map((q) =>
          row("question", q.id, `${q.question}${q.answer ? ` → ${q.answer}` : ""}`),
        )}
      </ul>
    </main>
  );
}
