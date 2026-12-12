import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  EXPERIENCES_BY_ROLE,
  parseDinarToCentimes,
  INTERNAL_ROLES,
  NAVIGATION,
  ROLES,
  experiencesForRoles,
  formatDinar,
  isInternalRole,
  isRole,
  isSingleStoreCart,
  toCentimes,
  VIEW_STATES,
} from "./index";

describe("roles", () => {
  it("expose les six rôles validés et le rôle partenaire logistique", () => {
    expect([...ROLES].sort()).toEqual([
      "ADMIN",
      "BUSINESS_BUYER",
      "BUYER",
      "COMMERCIAL",
      "COMPTABLE",
      "JURISTE",
      "LOGISTICS_OPERATOR",
      "MANAGER",
      "MODERATEUR",
      "SELLER",
      "SUPPORT",
    ]);
  });
  it("identifie les rôles internes", () => {
    expect(INTERNAL_ROLES.every(isInternalRole)).toBe(true);
    expect(isInternalRole("BUYER")).toBe(false);
    expect(isRole("ROOT")).toBe(false);
  });
});

describe("navigation", () => {
  it("couvre chaque rôle et reste default deny pour une liste vide", () => {
    for (const r of ROLES) expect(EXPERIENCES_BY_ROLE[r].length).toBeGreaterThan(0);
    expect(experiencesForRoles([])).toEqual([]);
  });
  it("max 5 entrées de navigation basse (charte)", () => {
    for (const items of Object.values(NAVIGATION)) expect(items.length).toBeLessThanOrEqual(5);
  });
  it("correspond à design/screens.json", () => {
    const spec = JSON.parse(
      readFileSync(new URL("../../../design/screens.json", import.meta.url), "utf8"),
    ) as { navigation: Record<string, string[]> };
    for (const [exp, labels] of Object.entries(spec.navigation)) {
      expect(NAVIGATION[exp as keyof typeof NAVIGATION].length).toBe(labels.length);
    }
  });
});

describe("argent", () => {
  it("refuse les flottants", () => {
    expect(() => toCentimes(10.5)).toThrow();
    expect(() => toCentimes("12.5")).toThrow();
    expect(toCentimes("123400")).toBe(123400n);
  });
  it("formate en DA / دج", () => {
    expect(formatDinar(123456n, "fr-DZ")).toMatch(/DA$/);
    expect(formatDinar(123456n, "ar-DZ")).toMatch(/دج$/);
    expect(formatDinar(-5n, "fr-DZ")).toMatch(/^-/);
  });
});

describe("logistique et états", () => {
  it("panier mono-boutique par défaut", () => {
    const base = { destinationRef: "x", segment: "b2c" as const };
    expect(isSingleStoreCart({ ...base, storeIds: ["a", "a"] })).toBe(true);
    expect(isSingleStoreCart({ ...base, storeIds: ["a", "b"] })).toBe(false);
  });
  it("six états d'écran", () => expect(VIEW_STATES).toHaveLength(6));
});

describe("parseDinarToCentimes", () => {
  it("convertit sans flottant", () => {
    expect(parseDinarToCentimes("12,50")).toBe(1250n);
    expect(parseDinarToCentimes("12.5")).toBe(1250n);
    expect(parseDinarToCentimes("3")).toBe(300n);
    expect(parseDinarToCentimes("0.05")).toBe(5n);
  });
  it("refuse les valeurs invalides ou nulles", () => {
    for (const v of ["", "0", "0,00", "-1", "1e3", "1,234", "abc", "1 000"])
      expect(parseDinarToCentimes(v)).toBeNull();
  });
});
