import { describe, expect, it } from "vitest";
import { checkoutGate, createLatest } from "./async-guard";

describe("réponses périmées", () => {
  it("seule la dernière requête est retenue, même si une ancienne répond après", async () => {
    const latest = createLatest();
    let shown = "";
    const run = async (label: string, delay: number) => {
      const id = latest.next();
      await new Promise((r) => setTimeout(r, delay));
      if (latest.isCurrent(id)) shown = label;
    };
    await Promise.all([run("adresse A (lente)", 30), run("adresse B (rapide)", 5)]);
    expect(shown).toBe("adresse B (rapide)");
  });
  it("cancel invalide ce qui est en vol", async () => {
    const latest = createLatest();
    const id = latest.next();
    latest.cancel();
    expect(latest.isCurrent(id)).toBe(false);
  });
});

describe("garde-fou de confirmation de commande", () => {
  const base = {
    hasAddress: true,
    hasMethod: true,
    busy: false,
    phase: "ready" as const,
    quote: { enabled: true, feeCents: 300 },
  };
  it("autorise seulement avec adresse, mode et frais connus", () => {
    expect(checkoutGate(base)).toBe("ok");
    expect(checkoutGate({ ...base, quote: { enabled: false, feeCents: 0 } })).toBe("ok");
  });
  it("bloque : incomplet, double appui, calcul en cours, erreur, zone non desservie", () => {
    expect(checkoutGate({ ...base, hasAddress: false })).toBe("incomplete");
    expect(checkoutGate({ ...base, hasMethod: false })).toBe("incomplete");
    expect(checkoutGate({ ...base, busy: true })).toBe("busy");
    expect(checkoutGate({ ...base, phase: "loading" })).toBe("wait");
    expect(checkoutGate({ ...base, phase: "idle" })).toBe("wait");
    expect(checkoutGate({ ...base, phase: "error", quote: null })).toBe("unknown");
    expect(checkoutGate({ ...base, quote: { enabled: true, feeCents: null } })).toBe("unserved");
  });
});
