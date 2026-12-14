import { t, type Locale } from "@mentouji/i18n";

export function SiteFooter({ locale }: { locale: Locale }) {
  return (
    <footer className="w-footer">
      <div className="w-footer__inner">
        <p>
          <strong>{t(locale, "app.name")}</strong>
          <br />
          {t(locale, "app.tagline")}
        </p>
        <p>
          <a href={`/${locale}/aide`}>{t(locale, "home.help")}</a>
        </p>
      </div>
    </footer>
  );
}
