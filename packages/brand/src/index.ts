import manifest from "./manifest.json";

export type LogoKey = (typeof manifest.logos)[number]["key"];
export type LogoEntry = { key: LogoKey; asset: string; width: number; height: number };

export const LOGOS = manifest.logos as readonly (LogoEntry & {
  source: string;
  sha256: string;
  cleanSha256: string;
  alpha: boolean;
})[];

/** Logo principal d'une expérience : Public vert, Pro or, Business bleu, back-office = logo principal. */
export const logoForExperience = (exp: "public" | "pro" | "business" | "backoffice"): LogoKey =>
  exp === "backoffice" ? "main" : exp;

export const logoAssetPath = (key: LogoKey, base = "/brand"): string => {
  const e = LOGOS.find((l) => l.key === key);
  if (!e) throw new Error(`Logo inconnu : ${key}`);
  return `${base}/${e.asset}`;
};
export const logoSize = (key: LogoKey): { width: number; height: number } => {
  const e = LOGOS.find((l) => l.key === key)!;
  return { width: e.width, height: e.height };
};
