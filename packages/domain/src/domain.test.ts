import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  EXPERIENCES_BY_ROLE,
  parseDinarToCentimes,
  parseFeeInput,
  deliveryPriceRows,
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
    // au-delà de 2^53 : les centimes restent exacts (aucun flottant)
    expect(formatDinar(99999899999000001n, "fr-DZ")).toMatch(/,01 DA$/);
    expect(formatDinar(123456n, "fr-DZ").replace(/\s/g, "")).toBe("1234,56DA");
    // tranches de 3 chiffres (zéros internes conservés) et exactitude au-delà de 2^53
    expect(formatDinar(100000050n, "fr-DZ").replace(/\s/g, "")).toBe("1000000,50DA");
    expect(formatDinar(99999899999000001n, "fr-DZ").replace(/\s/g, "")).toBe("999998999990000,01DA");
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

describe("parseFeeInput", () => {
  it("vide = non livré, zéro = offert, dinars → centimes, invalide signalé", () => {
    expect(parseFeeInput("")).toBeNull();
    expect(parseFeeInput("0")).toBe(0n);
    expect(parseFeeInput("350")).toBe(35000n);
    expect(parseFeeInput("12,5")).toBe(1250n);
    expect(parseFeeInput("abc")).toBe("invalid");
    expect(parseFeeInput("-3")).toBe("invalid");
  });
});

describe("deliveryPriceRows", () => {
  it("construit la liste par wilaya et audience, compte les saisies invalides", () => {
    const f: Record<string, string> = {
      fee_16_public: "350",
      fee_16_business: "",
      fee_31_public: "x",
      fee_31_business: "0",
    };
    const r = deliveryPriceRows((n) => f[n] ?? "", ["16", "31"]);
    expect(r.invalid).toBe(1);
    expect(r.rows).toContainEqual({ wilaya: "16", audience: "public", fee_cents: 35000 });
    expect(r.rows).toContainEqual({ wilaya: "16", audience: "business", fee_cents: null });
    expect(r.rows).toContainEqual({ wilaya: "31", audience: "business", fee_cents: 0 });
  });
});
