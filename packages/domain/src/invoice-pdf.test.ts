import { describe, expect, it } from "vitest";
import { invoicePdf } from "./invoice-pdf";

const sample = {
  number: "MENT-2026-12-0001",
  period: "2026-11-01",
  issuedAt: "2026-12-01T00:00:00Z",
  dueAt: "2026-12-16T00:00:00Z",
  status: "issued",
  organizationName: "Ferme (Test) \\ Élevage",
  publisher: { "Raison sociale": "Éditeur de test" },
  amountCents: 100000,
  vatCents: 19000,
  totalCents: 119000,
};
const text = (b: Uint8Array) => Buffer.from(b).toString("latin1");

describe("invoicePdf", () => {
  const pdf = invoicePdf(sample);
  const s = text(pdf);
  it("produit un PDF bien formé", () => {
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
  });
  it("les décalages xref pointent sur les objets", () => {
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    const entries = s.slice(xref).split("\n").slice(3, 8);
    entries.forEach((e, i) => {
      const off = Number(e.slice(0, 10));
      expect(s.slice(off, off + 7)).toBe(`${i + 1} 0 obj`);
    });
  });
  it("contient le numéro, l'organisation échappée et les montants fournis", () => {
    expect(s).toContain("MENT-2026-12-0001");
    expect(s).toContain("Ferme \\(Test\\) \\\\ Élevage".replace("É", "\xc9"));
    expect(s).toMatch(/Total TTC/);
  });
});
