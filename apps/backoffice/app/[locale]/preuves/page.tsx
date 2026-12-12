import { notFound, redirect } from "next/navigation";
import { t, isLocale } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { decideProof } from "./actions";

// Preuves de paiement en attente (BaridiMob, virement, acompte) : validées ici avant la confirmation de la commande.
export const dynamic = "force-dynamic";

export default async function Preuves({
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
  const { data: proofs } = await client
    .from("payment_proofs")
    .select("id,order_id,storage_path,created_at")
    .eq("status", "pending")
    .order("created_at");
  const links = await Promise.all(
    (proofs ?? []).map(async (p) => ({
      ...p,
      url: (await client.storage.from("preuves").createSignedUrl(p.storage_path, 120)).data
        ?.signedUrl,
    })),
  );
  return (
    <main style={{ maxInlineSize: "42rem" }}>
      <h1 className="mj-title">{t(locale, "proofs.title")}</h1>
      {erreur && <p role="alert">{t(locale, "proofs.error")}</p>}
      {links.length === 0 && <p>{t(locale, "proofs.empty")}</p>}
      <ul data-testid="proofs">
        {links.map((p) => (
          <li key={p.id}>
            {p.url ? (
              <a href={p.url}>{t(locale, "proofs.open")}</a>
            ) : (
              t(locale, "proofs.unavailable")
            )}{" "}
            — {p.order_id}
            <form action={decideProof}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="proof" value={p.id} />
              <input name="reason" placeholder={t(locale, "proofs.reason")} />
              <button name="decision" value="accept">
                {t(locale, "proofs.accept")}
              </button>
              <button name="decision" value="reject">
                {t(locale, "proofs.reject")}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
