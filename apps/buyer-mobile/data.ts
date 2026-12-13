import { useCallback, useEffect, useState } from "react";
import {
  DEMO_PRODUCTS,
  DEMO_STORES,
  fetchProducts,
  fetchStores,
  type ProductSummary,
  type StoreSummary,
  type ViewState,
} from "@mentouji/domain";

export const API_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
export const API_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL;
export const CFG = API_URL && API_KEY ? { url: API_URL, anonKey: API_KEY } : null;
/** Sans serveur configuré, l'application montre des données FICTIVES signalées par un bandeau. */
export const DEMO = CFG === null;

const norm = (s: string) => s.toLowerCase();

export const useProducts = (opts: { query?: string; origin?: string; token?: string | null }) => {
  const [state, setState] = useState<ViewState>("loading");
  const [items, setItems] = useState<ProductSummary[]>([]);
  const load = useCallback(async () => {
    if (!CFG) {
      const q = norm(opts.query ?? "");
      const o = norm(opts.origin ?? "");
      const list = DEMO_PRODUCTS.filter(
        (p) =>
          (!q || norm(p.name_fr).includes(q) || (p.name_ar ?? "").includes(q)) &&
          (!o || norm(p.origin ?? "").includes(o)),
      );
      setItems(list);
      setState(list.length ? "ready" : "empty");
      return;
    }
    setState("loading");
    const r = await fetchProducts(CFG, { ...opts, token: opts.token ?? undefined });
    setItems(r.items);
    setState(r.state);
  }, [opts.query, opts.origin, opts.token]);
  useEffect(() => {
    void load();
  }, [load]);
  return { state, items, reload: load };
};

export const useStores = () => {
  const [items, setItems] = useState<StoreSummary[]>(DEMO ? DEMO_STORES : []);
  useEffect(() => {
    if (!CFG) return;
    void fetchStores(CFG).then((r) => setItems(r.items));
  }, []);
  return items;
};
