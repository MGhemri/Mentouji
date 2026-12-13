import { formatDinar, toCentimes } from "./money";

/** Données d'une facture mensuelle Mentouji à un vendeur (reprises de `seller_invoices`, éditeur figé à l'émission). */
export type InvoicePdfInput = {
  number: string;
  period: string; // AAAA-MM-JJ (premier jour du mois facturé)
  issuedAt: string;
  dueAt: string;
  status: string;
  organizationName: string;
  publisher: Record<string, string>;
  amountCents: number;
  vatCents: number;
  totalCents: number;
};

const CP1252: Record<string, number> = {
  "€": 0x80,
  "’": 0x92,
  "‘": 0x91,
  "“": 0x93,
  "”": 0x94,
  "–": 0x96,
  "—": 0x97,
  œ: 0x9c,
  Œ: 0x8c,
};
const encode = (s: string): number[] =>
  [...s].map((ch) => {
    const code = ch.codePointAt(0)!;
    if (code === 0x202f || code === 0x00a0) return 0x20; // espaces insécables de Intl
    return CP1252[ch] ?? (code < 256 ? code : 0x3f);
  });
const esc = (s: string) =>
  encode(s).flatMap((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? [0x5c, b] : [b]));
const bytes = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

const dateFr = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "UTC" });
const STATUS_FR: Record<string, string> = { issued: "Émise", paid: "Payée", void: "Annulée" };

/** Facture en PDF (une page A4, texte Helvetica en français). Les montants viennent des données fournies : rien n'est calculé ici. */
export const invoicePdf = (inv: InvoicePdfInput): Uint8Array => {
  const money = (c: number) => formatDinar(toCentimes(String(c)), "fr-DZ");
  const rows: [number, string, number][] = [];
  let y = 790;
  const line = (text: string, size = 11, gap = 18) => {
    rows.push([y, text, size]);
    y -= gap;
  };
  line("FACTURE", 20, 30);
  line(`Numéro : ${inv.number}`, 12);
  line(`Période facturée : ${inv.period.slice(0, 7)}`);
  line(`Émise le ${dateFr(inv.issuedAt)} — à payer avant le ${dateFr(inv.dueAt)}`);
  line(`Statut : ${STATUS_FR[inv.status] ?? inv.status}`, 11, 30);
  line("Émetteur", 13);
  for (const [k, v] of Object.entries(inv.publisher)) if (v) line(`${k} : ${v}`, 10, 14);
  y -= 12;
  line("Facturé à", 13);
  line(inv.organizationName, 11, 30);
  line(`Montant hors taxe : ${money(inv.amountCents)}`);
  line(`TVA : ${money(inv.vatCents)}`);
  line(`Total TTC : ${money(inv.totalCents)}`, 14);
  const content: number[] = [];
  for (const [yy, text, size] of rows) {
    content.push(...bytes(`BT /F1 ${size} Tf 56 ${yy} Td (`), ...esc(text), ...bytes(") Tj ET\n"));
  }
  const objs: number[][] = [
    bytes("<< /Type /Catalog /Pages 2 0 R >>"),
    bytes("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    bytes(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    ),
    bytes("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
    [...bytes(`<< /Length ${content.length} >>\nstream\n`), ...content, ...bytes("\nendstream")],
  ];
  const out: number[] = [...bytes("%PDF-1.4\n")];
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out.push(...bytes(`${i + 1} 0 obj\n`), ...o, ...bytes("\nendobj\n"));
  });
  const xref = out.length;
  out.push(...bytes(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`));
  for (const off of offsets) out.push(...bytes(`${String(off).padStart(10, "0")} 00000 n \n`));
  out.push(
    ...bytes(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`),
  );
  return Uint8Array.from(out);
};
