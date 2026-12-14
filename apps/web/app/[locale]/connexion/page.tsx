import { notFound } from "next/navigation";
import { isLocale, t } from "@mentouji/i18n";
import { login, reset } from "./actions";

export const dynamic = "force-dynamic";

const ERRORS: Record<
  string,
  "auth.error.invalid" | "auth.error.rate" | "auth.error.link" | "auth.error.unavailable"
> = {
  invalide: "auth.error.invalid",
  debit: "auth.error.rate",
  lien: "auth.error.link",
  indisponible: "auth.error.unavailable",
};

export default async function Connexion({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string; envoye?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { erreur, envoye } = await searchParams;
  const errorKey = erreur ? ERRORS[erreur] : undefined;
  return (
    <main className="w-auth">
      <h1 className="mj-title">{t(locale, "auth.login.title")}</h1>
      {errorKey ? <p role="alert">{t(locale, errorKey)}</p> : null}
      {envoye ? <p role="status">{t(locale, "auth.reset.sent")}</p> : null}
      <form action={login} style={{ display: "grid", gap: "var(--space-3)" }}>
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t(locale, "auth.field.email")}
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            style={{ display: "block", inlineSize: "100%" }}
          />
        </label>
        <label>
          {t(locale, "auth.field.password")}
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            style={{ display: "block", inlineSize: "100%" }}
          />
        </label>
        <button className="mj-btn mj-btn--primary" type="submit">
          {t(locale, "auth.login.submit")}
        </button>
      </form>
      <p>
        <a className="mj-link" href={`/${locale}/inscription`}>
          {t(locale, "auth.signup.link")}
        </a>
      </p>
      <form
        action={reset}
        style={{ display: "grid", gap: "var(--space-3)", marginBlockStart: "var(--space-6)" }}
      >
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t(locale, "auth.reset.link")}
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            style={{ display: "block", inlineSize: "100%" }}
          />
        </label>
        <button className="mj-btn mj-btn--primary" type="submit">
          {t(locale, "auth.reset.submit")}
        </button>
      </form>
    </main>
  );
}
