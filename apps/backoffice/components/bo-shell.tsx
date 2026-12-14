"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { t, otherLocale, type Locale } from "@mentouji/i18n";
import { BrandLogo } from "@mentouji/ui";
import { GROUPS, SECTION_LABEL } from "../lib/sections";

/** Coque du back-office : en-tête (logo, langue, connexion) et menu latéral par rubriques. */
export function BoShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const pathname = usePathname() ?? `/${locale}`;
  const other = otherLocale(locale);
  const switchHref = pathname.replace(new RegExp(`^/${locale}(?=/|$)`), `/${other}`);
  const active = (id: string) => pathname.startsWith(`/${locale}/${id}`);
  return (
    <>
      <header className="bo-header">
        <div className="bo-header__bar">
          <a href={`/${locale}`} className="bo-header__logo">
            <BrandLogo logo="main" locale={locale} width={150} />
          </a>
          <div className="bo-header__actions">
            <a className="mj-link" href={`/${locale}/connexion`}>
              {t(locale, "auth.login.title")}
            </a>
            <a className="mj-link" href={switchHref} hrefLang={other} lang={other}>
              {t(locale, "locale.switch")}
            </a>
          </div>
        </div>
      </header>
      <div className="bo-layout">
        <nav className="bo-side" aria-label={t(locale, "bo.home.title")}>
          <a href={`/${locale}`} aria-current={pathname === `/${locale}` ? "page" : undefined}>
            {t(locale, "bo.home.title")}
          </a>
          {GROUPS.map((g) => (
            <div key={g.key} className="bo-side__group">
              <p className="bo-side__title">{t(locale, g.key)}</p>
              {g.items.map((id) => (
                <a
                  key={id}
                  href={`/${locale}/${id}`}
                  aria-current={active(id) ? "page" : undefined}
                >
                  {t(locale, SECTION_LABEL(id))}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="bo-content">{children}</div>
      </div>
    </>
  );
}
