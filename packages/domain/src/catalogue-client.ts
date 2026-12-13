export type CatalogueItem = { id: string; name_fr: string; name_ar: string | null };
export type CatalogueResult =
  { state: "ready"; items: CatalogueItem[] } | { state: "empty" | "error" | "offline"; items: [] };

/**
 * Lecture publique du catalogue (PostgREST, clé publique uniquement). Les droits sont ceux de la RLS : l'anonyme ne voit
 * que les produits actifs. Traduit les échecs en états d'écran (offline = réseau injoignable, error = réponse refusée).
 */
export const fetchCatalogue = async (
  cfg: { url: string; anonKey: string },
  fetchImpl: typeof fetch = fetch,
  limit = 20,
): Promise<CatalogueResult> => {
  let res: Response;
  try {
    res = await fetchImpl(
      `${cfg.url.replace(/\/$/, "")}/rest/v1/products?select=id,name_fr,name_ar&order=created_at.desc&limit=${limit}`,
      { headers: { apikey: cfg.anonKey, accept: "application/json" } },
    );
  } catch {
    return { state: "offline", items: [] };
  }
  if (!res.ok) return { state: "error", items: [] };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { state: "error", items: [] };
  }
  if (!Array.isArray(body)) return { state: "error", items: [] };
  const items = body.filter(
    (r): r is CatalogueItem =>
      typeof r === "object" &&
      r !== null &&
      typeof (r as CatalogueItem).id === "string" &&
      typeof (r as CatalogueItem).name_fr === "string",
  );
  return items.length === 0 ? { state: "empty", items: [] } : { state: "ready", items };
};
