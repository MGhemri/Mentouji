import { notFound, redirect } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { SupportForm } from "./form";

// Support client (rôle SUPPORT, ADMIN) : une commande à la fois, coordonnées visibles seulement sur motif (référence de ticket), accès journalisé.
export const dynamic = "force-dynamic";

export default async function Support({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!readPublicEnv()) redirect(`/${locale}/connexion?erreur=indisponible`);
  const client = await serverSupabaseFromRequest();
  const gate = guard(await resolveSession(client), { requireMfa: true });
  if (!gate.allow) redirect(`/${locale}/${gate.reason === "mfa_required" ? "mfa" : "connexion"}`);
  return (
    <main style={{ maxInlineSize: "46rem" }}>
      <h1 className="mj-title">{t(locale, "support.title")}</h1>
      <p>{t(locale, "support.note")}</p>
      <SupportForm
        locale={locale}
        labels={{
          order: t(locale, "support.order"),
          reason: t(locale, "support.reason"),
          submit: t(locale, "support.submit"),
          error: t(locale, "support.error"),
          address: t(locale, "support.address"),
          items: t(locale, "support.items"),
        }}
      />
    </main>
  );
}
