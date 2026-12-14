import { notFound } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { DELETION } from "./content";

export const dynamic = "force-dynamic";

/** Suppression du compte : page publique (sans connexion), exigée par Google Play avec le parcours dans l'application. */
export default async function AccountDeletionPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const d = DELETION[locale];
  // Adresse fournie par l'éditeur (variable d'environnement serveur), jamais écrite en dur.
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim();
  return (
    <main>
      <h1>{d.title}</h1>
      <p>{d.intro}</p>
      <ol>
        {d.steps.map((s) => (
          <li key={s.title}>
            <h2>{s.title}</h2>
            {s.body.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </li>
        ))}
      </ol>
      <section>
        <h2>{d.erased.title}</h2>
        <ul>
          {d.erased.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2>{d.kept.title}</h2>
        <ul>
          {d.kept.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2>{d.limits.title}</h2>
        {d.limits.body.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </section>
      <section>
        <h2>{t(locale, "account.delete.contact")}</h2>
        {contact ? (
          <p>
            <a href={`mailto:${contact}`}>{contact}</a>
          </p>
        ) : (
          <p>{t(locale, "account.delete.contact.none")}</p>
        )}
        <p>
          <a href={`/${locale}/compte`}>{t(locale, "account.delete")}</a>
        </p>
      </section>
    </main>
  );
}
