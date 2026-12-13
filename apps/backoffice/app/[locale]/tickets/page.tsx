import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { closeTicket, replyTicket } from "./actions";

// File des tickets de support (SUPPORT, MANAGER, ADMIN) : réponse et clôture, journalisées.
export const dynamic = "force-dynamic";

export default async function Tickets({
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
  const { data: tickets } = await client
    .from("support_tickets")
    .select("id,subject,status")
    .neq("status", "closed")
    .order("updated_at", { ascending: true })
    .limit(100);
  const ids = (tickets ?? []).map((x) => x.id);
  const { data: messages } = ids.length
    ? await client
        .from("ticket_messages")
        .select("ticket_id,staff,body,id")
        .in("ticket_id", ids)
        .order("id")
    : { data: [] };
  const hidden = <input type="hidden" name="locale" value={locale} />;
  return (
    <main style={{ maxInlineSize: "52rem" }}>
      <h1 className="mj-title">{t(locale, "tickets.title")}</h1>
      <p>{t(locale, "tickets.note")}</p>
      {erreur && <p role="alert">{t(locale, "tickets.error")}</p>}
      {(tickets ?? []).length === 0 && <p>{t(locale, "tickets.empty")}</p>}
      <ul data-testid="tickets-queue">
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
          </li>
        ))}
      </ul>
    </main>
  );
}
