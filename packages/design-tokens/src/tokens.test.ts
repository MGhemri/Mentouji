import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { tokens, contrastRatio, meetsAA } from "./index";

describe("tokens", () => {
  it("sont synchronisés avec design/tokens.json", () => {
    execFileSync("node", ["../../../scripts/gen-tokens.mjs", "--check"], {
      cwd: import.meta.dirname,
    });
  });
  it("respectent la grille 4/8 et la cible tactile 48", () => {
    expect(tokens.touchTarget).toBe(48);
    for (const s of tokens.space) expect(s % 4).toBe(0);
  });
  it("blanc sur olive et sur terre cuite : AA texte normal", () => {
    expect(meetsAA(tokens.color.semantic.onPrimary, tokens.color.brand.olive)).toBe(true);
    expect(meetsAA(tokens.color.semantic.onPrimary, tokens.color.brand.terracotta)).toBe(true);
  });
  it("texte charbon sur crème et sable : AA", () => {
    expect(meetsAA(tokens.color.brand.charcoal, tokens.color.brand.cream)).toBe(true);
    expect(meetsAA(tokens.color.brand.charcoal, tokens.color.brand.sand)).toBe(true);
  });
  it("couleurs sémantiques lisibles sur crème (AA)", () => {
    for (const k of ["success", "warning", "danger", "info"] as const)
      expect(meetsAA(tokens.color.semantic[k], tokens.color.brand.cream), k).toBe(true);
  });
  it("or : refusé en texte clair sur crème (charte)", () => {
    expect(meetsAA(tokens.color.brand.gold, tokens.color.brand.cream)).toBe(false);
  });
  it("accents d'expérience : contraste blanc documenté", () => {
    // Information de recette (non bloquante pour public/pro : usage décoratif / grand texte).
    const r = Object.fromEntries(
      Object.entries(tokens.color.experience).map(([k, v]) => [k, contrastRatio("#FFFFFF", v)]),
    );
    expect(r.business).toBeGreaterThanOrEqual(4.5);
  });
});
