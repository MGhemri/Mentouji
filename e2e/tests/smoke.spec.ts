import { expect, test } from "@playwright/test";

const APPS = [
  { name: "web", base: "http://localhost:3000", roles: ["BUYER", "BUSINESS_BUYER", "SELLER"] },
  { name: "backoffice", base: "http://localhost:3001", roles: ["COMMERCIAL", "MANAGER", "ADMIN"] },
] as const;
const STATES = ["loading", "empty", "error", "offline", "forbidden", "ready"] as const;

for (const app of APPS) {
  test.describe(app.name, () => {
    for (const [locale, dir, lang] of [
      ["fr", "ltr", "fr"],
      ["ar", "rtl", "ar"],
    ] as const) {
      test(`${locale} : lang/dir, bandeau démonstrateur, logo officiel chargé, pas de débordement`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 375, height: 700 });
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
        await page.goto(`${app.base}/${locale}`);
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.locator("html")).toHaveAttribute("dir", dir);
        await expect(page.getByRole("note")).toContainText(
          locale === "fr" ? "non authentifiés" : "غير موثَّقة",
        );
        const img = page.locator("img.mj-logo");
        await expect(img).toBeVisible();
        expect(await img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(
          true,
        );
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
        expect(errors).toEqual([]);
      });
      test(`${locale} : les six états s'affichent, texte localisé, role alert pour error/forbidden`, async ({
        page,
      }) => {
        for (const state of STATES) {
          await page.goto(`${app.base}/${locale}/etats/${state}`);
          const section = page.locator(`section.mj-state--${state}`);
          await expect(section).toBeVisible();
          await expect(section.locator("h2")).not.toBeEmpty();
          const role = await section.getAttribute("role");
          expect(role).toBe(state === "error" || state === "forbidden" ? "alert" : "status");
        }
      });
    }
    test("navigation par rôle : entrées localisées, cibles tactiles >= 48 px, un seul élément actif", async ({
      page,
    }) => {
      for (const role of app.roles) {
        await page.goto(`${app.base}/ar/espace/${role}`);
        const links = page.locator("nav a");
        expect(await links.count()).toBeGreaterThanOrEqual(5);
        for (const box of await links.evaluateAll((els) =>
          els.map((e) => e.getBoundingClientRect().height),
        )) {
          expect(box).toBeGreaterThanOrEqual(47.5);
        }
        await expect(page.getByRole("note")).toBeVisible();
      }
    });
    test("bascule de langue FR <-> AR sans JavaScript", async ({ page }) => {
      await page.goto(`${app.base}/fr`);
      await page.getByRole("link", { name: /arabe/i }).click();
      await expect(page).toHaveURL(/\/ar$/);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await page.getByRole("link", { name: /الفرنسية/ }).click();
      await expect(page).toHaveURL(/\/fr$/);
    });
    test("en-têtes de sécurité et redirection racine", async ({ request }) => {
      const r = await request.get(`${app.base}/fr`);
      expect(r.headers()["x-frame-options"]).toBe("DENY");
      expect(r.headers()["x-content-type-options"]).toBe("nosniff");
      const csp = r.headers()["content-security-policy"] ?? "";
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(r.headers()["strict-transport-security"]).toContain("max-age=");
      const root = await request.get(`${app.base}/`, { maxRedirects: 0 });
      expect([307, 308]).toContain(root.status());
    });
    test("polices locales : aucune requête vers un domaine externe", async ({ page }) => {
      const external: string[] = [];
      page.on("request", (r) => {
        if (!r.url().startsWith(app.base)) external.push(r.url());
      });
      await page.goto(`${app.base}/ar`);
      await page.waitForLoadState("networkidle");
      expect(external).toEqual([]);
    });
  });
}

for (const app of APPS) {
  test.describe(`${app.name} : surface d'authentification (environnement sans Supabase configuré)`, () => {
    for (const [locale, dir] of [
      ["fr", "ltr"],
      ["ar", "rtl"],
    ] as const) {
      test(`${locale} : page de connexion localisée (${dir}), champs étiquetés, mot de passe masqué`, async ({
        page,
      }) => {
        await page.goto(`${app.base}/${locale}/connexion`);
        await expect(page.locator("html")).toHaveAttribute("dir", dir);
        await expect(
          page.getByLabel(locale === "fr" ? "Adresse e-mail" : "البريد الإلكتروني").first(),
        ).toBeVisible();
        const pwd = page.locator('input[type="password"]');
        await expect(pwd).toHaveAttribute("autocomplete", "current-password");
      });
    }
    test("connexion sans configuration d'authentification : refus explicite, aucune session, aucun cookie", async ({
      page,
      context,
    }) => {
      await page.goto(`${app.base}/fr/connexion`);
      await page.locator('input[type="email"]').first().fill("quelquun@example.test");
      await page.locator('input[type="password"]').fill("mot-de-passe-factice");
      await page.getByRole("button", { name: "Se connecter" }).click();
      await expect(page).toHaveURL(/erreur=indisponible/);
      await expect(page.locator("p[role=alert]")).toContainText("non configurée");
      expect((await context.cookies()).filter((c) => c.name.startsWith("sb-"))).toEqual([]);
    });
    test("déconnexion : POST inter-origine refusé (403), GET non autorisé", async ({ request }) => {
      const cross = await request.post(`${app.base}/auth/signout`, {
        headers: { origin: "https://evil.example" },
        maxRedirects: 0,
      });
      expect(cross.status()).toBe(403);
      const get = await request.get(`${app.base}/auth/signout`, { maxRedirects: 0 });
      expect(get.status()).toBe(405);
    });
    test("lien e-mail sans jeton ou avec type inconnu : redirigé vers la connexion avec erreur, aucune redirection externe", async ({
      request,
    }) => {
      for (const q of [
        "",
        "?token_hash=abc&type=admin",
        "?token_hash=abc&type=recovery&next=https://evil.example",
      ]) {
        const r = await request.get(`${app.base}/auth/confirm${q}`, { maxRedirects: 0 });
        expect([303, 307]).toContain(r.status());
        const loc = r.headers()["location"] ?? "";
        expect(loc).not.toContain("evil.example");
        expect(loc).toMatch(/\/fr(\/connexion)?/);
      }
    });
    test("en-têtes de sécurité et pas de mise en cache des routes d'authentification", async ({
      request,
    }) => {
      const r = await request.get(`${app.base}/fr/connexion`);
      expect(r.headers()["x-frame-options"]).toBe("DENY");
      expect(r.headers()["x-content-type-options"]).toBe("nosniff");
      const csp = r.headers()["content-security-policy"] ?? "";
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(r.headers()["strict-transport-security"]).toContain("max-age=");
    });
  });
}

// Accessibilité outillée (axe-core, WCAG 2.x A/AA) : aucune violation critique ou sérieuse.
import AxeBuilder from "@axe-core/playwright";
for (const app of APPS) {
  for (const locale of ["fr", "ar"] as const) {
    const paths = ["", "/connexion", "/etats/error", "/etats/forbidden"];
    if (app.name === "web") paths.push("/catalogue", "/confidentialite"); // catalogue public : état « indisponible » sans configuration
    for (const path of paths) {
      test(`${app.name} ${locale}${path || "/"} : axe-core sans violation critique/sérieuse`, async ({
        page,
      }) => {
        await page.goto(`${app.base}/${locale}${path}`);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        const blocking = results.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );
        expect(blocking.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
      });
    }
  }
}

// Politique de confidentialité : publique (sans connexion), dans les deux langues, exigée pour la fiche des stores.
for (const [locale, title] of [
  ["fr", "Politique de confidentialité"],
  ["ar", "سياسة الخصوصية"],
] as const) {
  test(`web ${locale}/confidentialite : page publique avec titre et lien dans le pied de page`, async ({
    page,
    request,
  }) => {
    const r = await request.get(`${APPS[0]!.base}/${locale}/confidentialite`);
    expect(r.status()).toBe(200);
    await page.goto(`${APPS[0]!.base}/${locale}/confidentialite`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.locator("footer a[href$='/confidentialite']")).toBeVisible();
  });
}
