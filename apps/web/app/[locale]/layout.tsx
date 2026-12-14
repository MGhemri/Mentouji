import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { LOCALES, direction, isLocale, t } from "@mentouji/i18n";
import "@mentouji/design-tokens/tokens.css";
import "@mentouji/ui/fonts";
import "@mentouji/ui/ui.css";

export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));
export const dynamicParams = false;

export const generateMetadata = async ({ params }: { params: Promise<{ locale: string }> }) => {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return {
    title: `${t(locale, "app.name")} — Marketplace`,
    description: t(locale, "app.tagline"),
    icons: { icon: "/brand/icon-public.png" },
  };
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} dir={direction(locale)}>
      <body
        className="mj-root"
        dir={direction(locale)}
        style={{ margin: 0, padding: "var(--space-6)", minBlockSize: "100vh" }}
      >
        {children}
        <footer style={{ marginBlockStart: "var(--space-6)" }}>
          <a href={`/${locale}/suppression-compte`}>{t(locale, "account.delete.page")}</a>
        </footer>
      </body>
    </html>
  );
}
