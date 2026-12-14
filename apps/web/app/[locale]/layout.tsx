import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { LOCALES, direction, isLocale, t } from "@mentouji/i18n";
import "@mentouji/design-tokens/tokens.css";
import "@mentouji/ui/fonts";
import "@mentouji/ui/ui.css";
import "../web.css";
import { SiteHeader } from "../../components/site-header";
import { SiteFooter } from "../../components/site-footer";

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
        style={{ margin: 0, minBlockSize: "100vh" }}
      >
        <SiteHeader locale={locale} />
        <div className="w-page">{children}</div>
        <SiteFooter locale={locale} />
      </body>
    </html>
  );
}
