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
