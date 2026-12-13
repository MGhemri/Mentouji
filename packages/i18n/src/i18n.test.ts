import { describe, expect, it } from "vitest";
import { ar } from "./ar";
import { fr } from "./fr";
import { NAVIGATION, ROLES } from "@mentouji/domain";
import { direction, messageKeys, t, isLocale, intlLocale } from "./index";

describe("i18n FR/AR", () => {
  it("les deux catalogues ont exactement les mêmes clés", () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(fr).sort());
  });
  it("aucune traduction arabe vide ni identique au français (hors marque/sigles)", () => {
    const allowed = new Set(["nav.backoffice.crm"]);
    for (const k of messageKeys()) {
      expect(ar[k].trim().length, k).toBeGreaterThan(0);
      if (!allowed.has(k)) expect(ar[k], k).not.toBe(fr[k]);
    }
  });
  it("l'arabe contient bien de l'écriture arabe", () => {
    for (const k of messageKeys()) expect(/[؀-ۿ]/.test(ar[k]), k).toBe(true);
  });
  it("RTL pour l'arabe uniquement", () => {
    expect(direction("ar")).toBe("rtl");
    expect(direction("fr")).toBe("ltr");
    expect(intlLocale("ar")).toBe("ar-DZ");
    expect(isLocale("en")).toBe(false);
  });
  it("chaque entrée de navigation et chaque rôle est traduit", () => {
    for (const items of Object.values(NAVIGATION))
      for (const i of items) expect(fr).toHaveProperty([i.labelKey]);
    for (const r of ROLES) expect(fr).toHaveProperty([`role.${r}`]);
    expect(t("ar", "action.retry")).toBe(ar["action.retry"]);
  });
});
