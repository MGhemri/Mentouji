import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { closeTicket, openTicket, replyTicket } from "./actions";

// Aide : l'utilisateur ouvre un ticket, suit les réponses du support et peut le clore.
export const dynamic = "force-dynamic";

export default async function Aide({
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
  const { data: tickets } = await client
    .from("support_tickets")
    .select("id,subject,status")
    .order("updated_at", { ascending: false })
    .limit(30);
  const ids = (tickets ?? []).map((x) => x.id);
  const { data: messages } = ids.length
    ? await client
        .from("ticket_messages")
        .select("ticket_id,staff,body,id")
        .in("ticket_id", ids)
        .order("id")
    : { data: [] };
  const { data: orders } = await client
    .from("orders")
    .select("id,created_at")
    .order("created_at", { ascending: false })
    .limit(20);
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "help.title")}</h1>
      <p>{t(locale, "help.intro")}</p>
      {erreur && <p role="alert">{t(locale, "help.error")}</p>}
      <form action={openTicket} style={{ display: "grid", gap: "var(--space-2)" }}>
        {hidden}
        <label>
          {t(locale, "help.subject")}
          <input name="subject" required minLength={3} maxLength={150} />
        </label>
        <label>
          {t(locale, "help.order")}
          <select name="order" defaultValue="">
            <option value="">—</option>
            {(orders ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.id.slice(0, 8)} — {o.created_at.slice(0, 10)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(locale, "help.message")}
          <textarea name="body" rows={4} required maxLength={3000} />
        </label>
        <button type="submit">{t(locale, "help.send")}</button>
      </form>
      <h2>{t(locale, "help.mine")}</h2>
      {(tickets ?? []).length === 0 && <p>{t(locale, "help.none")}</p>}
      <ul data-testid="help-tickets">
        {(tickets ?? []).map((tk) => (
          <li key={tk.id}>
            <strong>{tk.subject}</strong> — {t(locale, `help.status.${tk.status}` as never)}
            <ul>
              {(messages ?? [])
                .filter((m) => m.ticket_id === tk.id)
                .map((m) => (
                  <li key={m.id}>
                    {m.staff ? `${t(locale, "help.staff")} : ` : ""}
                    {m.body}
                  </li>
                ))}
            </ul>
            {tk.status !== "closed" && (
              <>
                <form action={replyTicket} style={{ display: "grid", gap: "var(--space-2)" }}>
                  {hidden}
                  <input type="hidden" name="ticket" value={tk.id} />
                  <input
                    name="body"
                    required
                    aria-label={t(locale, "help.reply")}
                    placeholder={t(locale, "help.reply")}
                  />
                  <button type="submit">{t(locale, "help.reply.send")}</button>
                </form>
                <form action={closeTicket}>
                  {hidden}
                  <input type="hidden" name="ticket" value={tk.id} />
                  <button type="submit">{t(locale, "help.close")}</button>
                </form>
              </>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
