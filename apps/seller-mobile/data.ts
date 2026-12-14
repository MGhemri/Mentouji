export const API_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
export const API_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL;
export const CFG = API_URL && API_KEY ? { url: API_URL, anonKey: API_KEY } : null;
/** Sans serveur configuré : chiffres FICTIFS signalés par un bandeau. */
export const DEMO = CFG === null;
