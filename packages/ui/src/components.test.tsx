import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NAVIGATION, VIEW_STATES } from "@mentouji/domain";
import { t } from "@mentouji/i18n";
import { BrandLogo, Button, NavBar, StateView } from "./index";
import { readFileSync } from "node:fs";

describe("StateView", () => {
  it.each(["fr", "ar"] as const)(
    "rend les six états avec texte localisé (%s), sans couleur seule",
    (locale) => {
      for (const state of VIEW_STATES) {
        const html = renderToStaticMarkup(<StateView state={state} locale={locale} />);
        expect(html).toContain(t(locale, `state.${state}.title` as never));
        expect(html).toContain(`mj-state--${state}`);
        expect(html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
      }
    },
  );
  it("error et forbidden sont annoncés (role=alert); loading expose aria-busy", () => {
    expect(renderToStaticMarkup(<StateView state="error" locale="fr" />)).toContain('role="alert"');
    expect(renderToStaticMarkup(<StateView state="forbidden" locale="fr" />)).toContain(
      'role="alert"',
    );
    expect(renderToStaticMarkup(<StateView state="loading" locale="fr" />)).toContain(
      'aria-busy="true"',
    );
  });
  it("forbidden ne révèle rien sur la ressource et propose retry seulement pour error/offline", () => {
    const forbidden = renderToStaticMarkup(
      <StateView state="forbidden" locale="fr" onRetry={() => {}} />,
    );
    expect(forbidden).not.toContain(t("fr", "action.retry"));
    expect(
      renderToStaticMarkup(<StateView state="error" locale="fr" onRetry={() => {}} />),
    ).toContain(t("fr", "action.retry"));
  });
});

describe("Button", () => {
  it("désactivé pendant le chargement et indique aria-busy", () => {
    const html = renderToStaticMarkup(<Button loading>OK</Button>);
    expect(html).toContain("disabled");
    expect(html).toContain('aria-busy="true"');
  });
});

describe("NavBar et logo", () => {
  it("navigation traduite, entrée active marquée, libellés arabes en RTL", () => {
    const html = renderToStaticMarkup(
      <NavBar
        items={NAVIGATION.pro}
        locale="ar"
        activeId="orders"
        hrefFor={(id) => `/ar/${id}`}
        label="nav"
      />,
    );
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain(t("ar", "nav.pro.orders"));
  });
  it("logo officiel : alt localisé, ratio conservé", () => {
    const html = renderToStaticMarkup(<BrandLogo logo="public" locale="ar" width={240} />);
    expect(html).toContain(t("ar", "brand.logo.alt"));
    expect(html).toContain('src="/brand/logo-public.png"');
    expect(html).toContain('height="104"'); // 240 * 824 / 1908
  });
});

describe("CSS", () => {
  const css = readFileSync(new URL("./ui.css", import.meta.url), "utf8");
  it("utilise des propriétés logiques (RTL) et respecte reduced-motion et cible tactile", () => {
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("var(--touch-target)");
    expect(css).not.toMatch(
      /margin-left|margin-right|padding-left|padding-right|text-align:\s*(left|right)|float:/,
    );
  });
});
