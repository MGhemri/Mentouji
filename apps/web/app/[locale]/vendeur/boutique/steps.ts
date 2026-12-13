/** Volets de la boutique virtuelle : champs enregistrés par étape (brouillon à chaque étape). */
export type Field = {
  name: string;
  kind: "text" | "area" | "check" | "list" | "number" | "phone";
  max?: number;
};
export const STEPS = [
  {
    id: "identite",
    fields: [
      { name: "tagline_fr", kind: "text", max: 140 },
      { name: "tagline_ar", kind: "text", max: 140 },
      { name: "story_fr", kind: "area", max: 2000 },
      { name: "story_ar", kind: "area", max: 2000 },
    ],
  },
  {
    id: "origine",
    fields: [
      { name: "wilaya", kind: "text", max: 60 },
      { name: "commune", kind: "text", max: 80 },
      { name: "place", kind: "text", max: 120 },
      { name: "organic", kind: "check" },
      { name: "labels", kind: "list" },
      { name: "know_how_fr", kind: "area", max: 600 },
      { name: "know_how_ar", kind: "area", max: 600 },
      { name: "season_fr", kind: "text", max: 120 },
      { name: "season_ar", kind: "text", max: 120 },
    ],
  },
  { id: "contact", fields: [{ name: "phone", kind: "phone" }] },
  { id: "paiement", fields: [] },
  {
    id: "livraison",
    fields: [
      { name: "lead_time_days", kind: "number" },
      { name: "delivery_wilayas", kind: "list" },
    ],
  },
] as const satisfies readonly { id: string; fields: readonly Field[] }[];

export type StepId = (typeof STEPS)[number]["id"];

/** Lit les valeurs d'un formulaire pour une étape ; undefined si une valeur est invalide. */
export const readStep = (
  step: (typeof STEPS)[number],
  get: (name: string) => string | null,
): Record<string, unknown> | undefined => {
  const out: Record<string, unknown> = {};
  for (const f of step.fields as readonly Field[]) {
    const raw = get(f.name);
    if (f.kind === "check") out[f.name] = raw === "on";
    else if (f.kind === "list")
      out[f.name] = (raw ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, f.name === "labels" ? 10 : 58);
    else if (f.kind === "number") {
      const n = (raw ?? "").trim() === "" ? null : Number(raw);
      if (n !== null && (!Number.isInteger(n) || n < 0 || n > 60)) return undefined;
      out[f.name] = n;
    } else if (f.kind === "phone") {
      const v = (raw ?? "").trim();
      if (v && !/^\+?[0-9 ]{8,16}$/.test(v)) return undefined;
      out[f.name] = v;
    } else {
      const v = (raw ?? "").trim();
      if (f.max && v.length > f.max) return undefined;
      out[f.name] = v;
    }
  }
  return out;
};
