import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { changeStatus, reviewDocument } from "./actions";

// Revue des dossiers : la liste est celle que la RLS autorise à ce compte (portée globale ou affectations) ;
// les boutons proposés sont les transitions de la table dossier_transitions, mais la base refuse toute transition non autorisée.
export const dynamic = "force-dynamic";

export default async function Dossiers({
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
  const { data: orgs } = await client
    .from("organizations")
    .select("id,name,type,status")
    .in("status", ["submitted", "under_review"])
    .order("created_at");
  const { data: transitions } = await client
    .from("dossier_transitions")
    .select("from_status,to_status,reason_required");
  const ids = (orgs ?? []).map((o) => o.id);
  const { data: docs } = ids.length
    ? await client
        .from("dossier_documents")
        .select("id,organization_id,kind,mime_type,size_bytes,status")
        .in("organization_id", ids)
        .is("removed_at", null)
    : { data: [] };
  return (
    <main>
      <h1 className="mj-title">{t(locale, "backoffice.dossiers.title")}</h1>
      {erreur && <p role="alert">{t(locale, "backoffice.dossiers.error")}</p>}
      {(orgs ?? []).length === 0 && <p>{t(locale, "backoffice.dossiers.empty")}</p>}
      <ul data-testid="dossiers">
        {(orgs ?? []).map((o) => (
          <li key={o.id}>
            <strong>{o.name}</strong> ({o.type}) —{" "}
            {t(locale, `dossier.status.${o.status}` as never)}
            <ul data-testid="dossier-docs">
              {(docs ?? [])
                .filter((d) => d.organization_id === o.id)
                .map((d) => (
                  <li key={d.id}>
                    {d.kind} · {d.mime_type} · {d.size_bytes} o · {d.status}
                    <form action={reviewDocument}>
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="doc" value={d.id} />
                      <input name="reason" placeholder={t(locale, "backoffice.dossiers.reason")} />
                      <button name="decision" value="accept">
                        {t(locale, "backoffice.dossiers.accept")}
                      </button>
                      <button name="decision" value="reject">
                        {t(locale, "backoffice.dossiers.reject")}
                      </button>
                    </form>
                  </li>
                ))}
            </ul>
            <form action={changeStatus}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="org" value={o.id} />
              <input name="reason" placeholder={t(locale, "backoffice.dossiers.reason")} />
              {(transitions ?? [])
                .filter((tr) => tr.from_status === o.status)
                .map((tr) => (
                  <button key={tr.to_status} name="to" value={tr.to_status}>
                    {t(locale, `dossier.status.${tr.to_status}` as never)}
                  </button>
                ))}
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
