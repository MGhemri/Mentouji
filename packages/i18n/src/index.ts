import { ar } from "./ar";
import { fr } from "./fr";

export const LOCALES = ["fr", "ar"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fr";
export type MessageKey = keyof typeof fr;

const catalogs: Record<Locale, Record<MessageKey, string>> = { fr, ar };

export const isLocale = (v: unknown): v is Locale => v === "fr" || v === "ar";
export const direction = (locale: Locale): "ltr" | "rtl" => (locale === "ar" ? "rtl" : "ltr");
/** Tags BCP 47 pour Intl (Algérie). */
export const intlLocale = (locale: Locale): string => (locale === "ar" ? "ar-DZ" : "fr-DZ");

/** Traduction avec repli sur le français signalé explicitement (jamais de clé brute à l'écran). */
export const t = (locale: Locale, key: MessageKey): string => catalogs[locale][key] ?? fr[key];
export const messageKeys = (): MessageKey[] => Object.keys(fr) as MessageKey[];
export const otherLocale = (locale: Locale): Locale => (locale === "fr" ? "ar" : "fr");
