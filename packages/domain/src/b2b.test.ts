import { describe, expect, it } from "vitest";
import {
  audienceAllows,
  canAcceptQuote,
  canAdvanceCrm,
  canTransitionRfq,
  unitPriceFor,
  validatePriceTiers,
  validateQuantity,
  type QuoteVersion,
} from "./b2b";

const tier = (minQty: number, maxQty: number | null, p = 100n) => ({
  minQty,
  maxQty,
  unitPriceCents: p,
});

describe("Mentouji Business — paliers de prix", () => {
  it("accepte des paliers contigus et croissants", () => {
    expect(validatePriceTiers([tier(1, 9), tier(10, 49, 90n), tier(50, null, 80n)])).toEqual([]);
  });
  it("refuse chevauchement, trou, plafond au milieu, prix négatif, liste vide", () => {
    expect(validatePriceTiers([tier(1, 10), tier(10, null)]).join()).toMatch(/chevauchement/);
    expect(validatePriceTiers([tier(1, 9), tier(12, null)]).join()).toMatch(/trou/);
    expect(validatePriceTiers([tier(1, null), tier(10, null)]).join()).toMatch(/sans plafond/);
    expect(validatePriceTiers([tier(1, null, -1n)]).join()).toMatch(/négatif/);
    expect(validatePriceTiers([])).not.toEqual([]);
  });
  it("prix applicable déterministe aux bornes", () => {
    const t = [tier(1, 9, 100n), tier(10, null, 90n)];
    expect([
      unitPriceFor(t, 9),
      unitPriceFor(t, 10),
      unitPriceFor(t, 1000),
      unitPriceFor(t, 0),
    ]).toEqual([100n, 90n, 90n, null]);
  });
});

describe("Mentouji Business — MOQ et conditionnement", () => {
  it("MOQ invalide et multiple du colis", () => {
    expect(validateQuantity(5, { moq: 10, packSize: 1 })).toHaveLength(1);
    expect(validateQuantity(25, { moq: 10, packSize: 12 })).toHaveLength(1);
    expect(validateQuantity(24, { moq: 10, packSize: 12 })).toEqual([]);
    expect(validateQuantity(1.5, { moq: 1, packSize: 1 })).not.toEqual([]);
  });
});

describe("Mentouji Business — visibilité B2C / B2B", () => {
  it("le vendeur choisit B2C, B2B ou les deux", () => {
    expect(audienceAllows("b2b", "individual")).toBe(false);
    expect(audienceAllows("b2b", "business")).toBe(true);
    expect(audienceAllows("b2c", "business")).toBe(false);
    expect(audienceAllows("both", "individual")).toBe(true);
  });
});

describe("Mentouji Business — devis versionné", () => {
  const q: QuoteVersion = {
    quoteId: "q",
    version: 2,
    status: "sent",
    validUntil: "2030-01-01T00:00:00Z",
    recipientOrgId: "orgX",
    totalCents: 1000n,
  };
  const now = new Date("2029-06-01T00:00:00Z");
  it("seule la version courante, envoyée, non expirée, par le destinataire est acceptable", () => {
    expect(canAcceptQuote(q, 2, "orgX", now)).toEqual({ ok: true });
    expect(canAcceptQuote(q, 3, "orgX", now)).toEqual({ ok: false, reason: "not_current" });
    expect(canAcceptQuote(q, 2, "orgY", now)).toEqual({ ok: false, reason: "not_recipient" });
    expect(canAcceptQuote({ ...q, status: "draft" }, 2, "orgX", now)).toEqual({
      ok: false,
      reason: "not_sent",
    });
    expect(canAcceptQuote({ ...q, status: "superseded" }, 2, "orgX", now)).toEqual({
      ok: false,
      reason: "not_current",
    });
    expect(canAcceptQuote(q, 2, "orgX", new Date("2030-01-02T00:00:00Z"))).toEqual({
      ok: false,
      reason: "expired",
    });
  });
});

describe("Mentouji Business — appels d'offres et CRM", () => {
  it("transitions d'appel d'offres", () => {
    expect(canTransitionRfq("draft", "published")).toBe(true);
    expect(canTransitionRfq("draft", "awarded")).toBe(false);
    expect(canTransitionRfq("awarded", "cancelled")).toBe(false);
  });
  it("parcours prospect B2B ordonné, « perdu » depuis un état non final", () => {
    expect(canAdvanceCrm("identified", "contacted")).toBe(true);
    expect(canAdvanceCrm("identified", "qualified")).toBe(false);
    expect(canAdvanceCrm("qualified", "lost")).toBe(true);
    expect(canAdvanceCrm("lost", "contacted")).toBe(false);
    expect(canAdvanceCrm("first_order", "recurring")).toBe(true);
  });
});
