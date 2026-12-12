/** Volets de la fiche produit : champs enregistrés par étape (brouillon à chaque étape). */
export type PField = {
  name: string;
  kind: "text" | "area" | "check" | "list" | "int" | "date" | "select";
  max?: number;
  options?: readonly string[];
};
export const PSTEPS = [
  { id: "photos", fields: [] },
  {
    id: "identite",
    fields: [
      { name: "tagline_fr", kind: "text", max: 140 },
      { name: "tagline_ar", kind: "text", max: 140 },
      { name: "variety", kind: "text", max: 80 },
      { name: "description_fr", kind: "area", max: 3000 },
      { name: "description_ar", kind: "area", max: 3000 },
    ],
  },
  {
    id: "terroir",
    fields: [
      { name: "origin_place", kind: "text", max: 120 },
      { name: "know_how_fr", kind: "area", max: 600 },
      { name: "know_how_ar", kind: "area", max: 600 },
      { name: "season_fr", kind: "text", max: 120 },
      { name: "season_ar", kind: "text", max: 120 },
    ],
  },
  {
    id: "composition",
    fields: [
      { name: "ingredients_fr", kind: "area", max: 1000 },
      { name: "ingredients_ar", kind: "area", max: 1000 },
      { name: "allergens_none", kind: "check" },
      { name: "allergens", kind: "list" },
      { name: "additives_fr", kind: "text", max: 300 },
      { name: "nutrition_fr", kind: "area", max: 600 },
      { name: "storage_fr", kind: "text", max: 300 },
      { name: "storage_ar", kind: "text", max: 300 },
    ],
  },
  { id: "famille", fields: [] },
  { id: "formats", fields: [] },
  {
    id: "vente",
    fields: [
      {
        name: "availability",
        kind: "select",
        options: ["in_stock", "seasonal", "preorder", "sold_out_until_harvest"],
      },
      { name: "season_from", kind: "date" },
      { name: "season_to", kind: "date" },
      { name: "moq", kind: "int" },
      { name: "prep_days", kind: "int" },
    ],
  },
  {
    id: "livraison",
    fields: [
      { name: "pack_weight_g", kind: "int" },
      { name: "pack_length_cm", kind: "int" },
      { name: "pack_width_cm", kind: "int" },
      { name: "pack_height_cm", kind: "int" },
      { name: "fragile", kind: "check" },
      { name: "cold_chain", kind: "check" },
      { name: "liquid", kind: "check" },
    ],
  },
  { id: "publier", fields: [] },
] as const satisfies readonly { id: string; fields: readonly PField[] }[];

/** Lit un volet ; undefined si une valeur est invalide. Un champ vide devient null/chaîne vide (retour à l'héritage de la boutique). */
export const readPStep = (
  step: (typeof PSTEPS)[number],
  get: (name: string) => string | null,
): Record<string, unknown> | undefined => {
  const out: Record<string, unknown> = {};
  for (const f of step.fields as readonly PField[]) {
    const raw = get(f.name);
    if (f.kind === "check") out[f.name] = raw === "on";
    else if (f.kind === "list")
      out[f.name] = (raw ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 14);
    else if (f.kind === "int") {
      const v = (raw ?? "").trim();
      if (v === "") out[f.name] = null;
      else {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > 100000) return undefined;
        out[f.name] = n;
      }
    } else if (f.kind === "date") {
      const v = (raw ?? "").trim();
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
      out[f.name] = v === "" ? null : v;
    } else if (f.kind === "select") {
      if (!(f.options as readonly string[]).includes(raw ?? "")) return undefined;
      out[f.name] = raw;
    } else {
      const v = (raw ?? "").trim();
      if (f.max && v.length > f.max) return undefined;
      out[f.name] = v;
    }
  }
  return out;
};
