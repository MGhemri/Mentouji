import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Issue #13 : couverture navigateur des écrans ajoutés (sans compte). Chaque page, en français et en arabe, doit répondre
 * sans erreur serveur, sans erreur JavaScript, avec la bonne langue et le bon sens d'écriture, sans débordement horizontal
 * sur petit écran. Une page protégée qui redirige vers la connexion est un résultat valide (accès refusé proprement).
 * Ce test ne remplace pas les parcours connectés ; il détecte les pages cassées. Exécuté seulement avec E2E_STACK=1.
 */
test.skip(!process.env.E2E_STACK, "nécessite la pile réelle");

const WEB = "http://localhost:3000";
const BACK = "http://localhost:3001";
const PAGES: Array<[string, string]> = [
  [WEB, "catalogue"],
  [WEB, "catalogue-pro"],
  [WEB, "appels-offres"],
  [WEB, "aide"],
  [WEB, "panier"],
  [WEB, "devis"],
  [WEB, "commandes"],
  [WEB, "vendeur/livraison"],
  [WEB, "vendeur/boutique"],
  [WEB, "vendeur/mise-en-avant"],
  [WEB, "vendeur/factures"],
  [BACK, "producteurs"],
  [BACK, "familles"],
  [BACK, "avis"],
  [BACK, "livraison"],
  [BACK, "incidents"],
  [BACK, "tickets"],
  [BACK, "crm"],
  [BACK, "tarifs-b2b"],
  [BACK, "facturation"],
];

for (const [base, path] of PAGES) {
  for (const [locale, dir] of [
    ["fr", "ltr"],
    ["ar", "rtl"],
  ] as const) {
    test(`${base.endsWith("3000") ? "web" : "back-office"} /${locale}/${path}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 700 });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const res = await page.goto(`${base}/${locale}/${path}`);
      expect(res?.status() ?? 0).toBeLessThan(500);
      await expect(page.locator("html")).toHaveAttribute("dir", dir);
      await expect(page.locator("body")).not.toBeEmpty();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
        ),
      ).toBe(true);
      expect(errors).toEqual([]);
      // Accessibilité outillée (WCAG 2.x A/AA) : aucune violation critique ou sérieuse, y compris sur la redirection de connexion.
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
