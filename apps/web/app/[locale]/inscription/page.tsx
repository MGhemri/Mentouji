import { notFound } from "next/navigation";
import { isLocale, t, otherLocale, type MessageKey } from "@mentouji/i18n";
import { BrandLogo, LocaleSwitch } from "@mentouji/ui";
import { signUp } from "./actions";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, MessageKey> = {
  invalide: "auth.signup.error.invalid",
  faible: "auth.signup.error.weak",
  debit: "auth.error.rate",
  indisponible: "auth.error.unavailable",
};
const TYPES = ["BUYER", "BUSINESS", "SELLER"] as const;

export default async function Inscription({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ erreur?: string; envoye?: string; type?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { erreur, envoye, type } = await searchParams;
  const chosen = (TYPES as readonly string[]).includes(type ?? "") ? String(type) : "BUYER";
  const errorKey = erreur ? ERRORS[erreur] : undefined;
  return (
    <main style={{ maxInlineSize: "28rem" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-4)",
        }}
      >
        <BrandLogo logo="public" locale={locale} width={160} />
        <LocaleSwitch locale={locale} href={`/${otherLocale(locale)}/inscription`} />
      </header>
      <h1 className="mj-title">{t(locale, "auth.signup.title")}</h1>
      {envoye ? (
        <section role="status">
          <p>{t(locale, "auth.signup.sent")}</p>
          {chosen !== "BUYER" ? <p>{t(locale, "auth.signup.sent.pro")}</p> : null}
          <p>
            <a className="mj-link" href={`/${locale}/connexion`}>
              {t(locale, "auth.login.title")}
            </a>
          </p>
        </section>
      ) : (
        <>
          {errorKey ? <p role="alert">{t(locale, errorKey)}</p> : null}
          <form action={signUp} style={{ display: "grid", gap: "var(--space-3)" }}>
            <input type="hidden" name="locale" value={locale} />
            <label>
              {t(locale, "auth.signup.type")}
              <select
                name="type"
                defaultValue={chosen}
                style={{ display: "block", inlineSize: "100%" }}
              >
                <option value="BUYER">{t(locale, "auth.signup.type.BUYER")}</option>
                <option value="BUSINESS">{t(locale, "auth.signup.type.BUSINESS")}</option>
                <option value="SELLER">{t(locale, "auth.signup.type.SELLER")}</option>
              </select>
            </label>
            <label>
              {t(locale, "auth.signup.name")}
              <input
                name="name"
                autoComplete="name"
                required
                minLength={2}
                maxLength={120}
                style={{ display: "block", inlineSize: "100%" }}
              />
            </label>
            <label>
              {t(locale, "auth.field.email")}
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                style={{ display: "block", inlineSize: "100%" }}
              />
            </label>
            <label>
              {t(locale, "auth.field.password")}
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                style={{ display: "block", inlineSize: "100%" }}
              />
            </label>
            <p>{t(locale, "auth.signup.hint")}</p>
            <button className="mj-btn mj-btn--primary" type="submit">
              {t(locale, "auth.signup.submit")}
            </button>
          </form>
          <p>
            <a className="mj-link" href={`/${locale}/connexion`}>
              {t(locale, "auth.signup.have")}
            </a>
          </p>
        </>
      )}
    </main>
  );
}
