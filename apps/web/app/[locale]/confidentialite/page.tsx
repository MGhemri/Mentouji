import { notFound } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { POLICY } from "./content";

export const dynamic = "force-dynamic";

/** Politique de confidentialité : page publique (sans connexion), exigée pour la fiche des stores. */
export default async function PrivacyPolicyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const p = POLICY[locale];
  // Adresse de contact fournie par l'éditeur (variable d'environnement serveur) : jamais écrite en dur dans le code.
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim();
  return (
    <main>
      <h1>{p.title}</h1>
      <p>{p.updated}</p>
      <p>{p.intro}</p>
      {p.sections.map((s) => (
        <section key={s.title}>
          <h2>{s.title}</h2>
          {s.body.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      ))}
      <section>
        <h2>{t(locale, "privacy.contact")}</h2>
        {contact ? (
          <p>
            <a href={`mailto:${contact}`}>{contact}</a>
          </p>
        ) : (
          <p>{t(locale, "privacy.contact.none")}</p>
        )}
      </section>
      <p>
        <a href={`/${locale}`}>{t(locale, "app.name")}</a>
      </p>
    </main>
  );
}
