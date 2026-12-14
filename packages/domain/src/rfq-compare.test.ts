import { describe, expect, it } from "vitest";
import { compareOffers, offerFromRow, RFQ_RESPONSES_SELECT } from "./rfq-compare";

const o = (id: string, p: number | string | bigint, d: number) => ({
  id,
  storeId: `s-${id}`,
  unitPriceCents: p,
  leadTimeDays: d,
});

describe("comparatif des offres", () => {
  it("trie par prix puis délai, calcule le total et marque la moins chère et la plus rapide", () => {
    const r = compareOffers([o("b", 1200, 2), o("a", 1000, 9), o("c", 1000, 5)], 50);
    expect(r.map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(r[0]).toMatchObject({
      totalCents: "50000",
      cheapest: true,
      fastest: false,
      extraCents: "0",
    });
    expect(r[1]).toMatchObject({ cheapest: true, fastest: false });
    expect(r[2]).toMatchObject({
      totalCents: "60000",
      cheapest: false,
      fastest: true,
      extraCents: "200",
    });
  });
  it("vide : liste vide ; une seule offre : à la fois moins chère et plus rapide", () => {
    expect(compareOffers([], 10)).toEqual([]);
    expect(compareOffers([o("a", 100, 3)], 10)[0]).toMatchObject({ cheapest: true, fastest: true });
  });
  it("grand total sans perte de précision, quantité invalide ramenée à zéro", () => {
    expect(compareOffers([o("a", 9_000_000_000, 1)], 1_000_000)[0]!.totalCents).toBe(
      "9000000000000000",
    );
    expect(compareOffers([o("a", 100, 1)], -5)[0]!.totalCents).toBe("0");
  });
  it("prix unitaire au-delà de 2^53 : aucune perte de centimes (chaîne ou bigint)", () => {
    const r = compareOffers([o("a", "9007199254740993", 1), o("b", 9007199254740995n, 1)], 3);
    expect(r[0]).toMatchObject({
      id: "a",
      unitPriceCents: "9007199254740993",
      totalCents: "27021597764222979",
      extraCents: "0",
    });
    expect(r[1]).toMatchObject({
      unitPriceCents: "9007199254740995",
      extraCents: "2",
      cheapest: false,
    });
  });
  it("égalité stable : à prix et délai égaux, ordre par identifiant", () => {
    expect(compareOffers([o("z", 1, 1), o("a", 1, 1)], 1).map((x) => x.id)).toEqual(["a", "z"]);
  });
});

describe("lecture des offres", () => {
  it("demande le prix en texte pour éviter l'arrondi JSON du bigint", () => {
    expect(RFQ_RESPONSES_SELECT).toContain("unit_price_cents::text");
  });
  it("garde un prix reçu en texte au-delà de 2^53, centime près", () => {
    const row = { id: "a", store_id: "s", unit_price_cents: "9007199254740993", lead_time_days: 2 };
    expect(offerFromRow(row).unitPriceCents).toBe("9007199254740993");
    expect(compareOffers([offerFromRow(row)], 2)[0]!.totalCents).toBe("18014398509481986");
  });
  it("refuse un nombre déjà arrondi ou un texte invalide", () => {
    const base = { id: "a", store_id: "s", lead_time_days: 1 };
    expect(() => offerFromRow({ ...base, unit_price_cents: Number("9007199254740993") })).toThrow();
    expect(() => offerFromRow({ ...base, unit_price_cents: "12,5" })).toThrow();
    expect(offerFromRow({ ...base, unit_price_cents: 1200 }).unitPriceCents).toBe("1200");
  });
});
