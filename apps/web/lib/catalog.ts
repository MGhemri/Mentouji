import type { serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { formatDinar, toCentimes } from "@mentouji/domain";
import { intlLocale, type Locale } from "@mentouji/i18n";

type SupabaseClient = Awaited<ReturnType<typeof serverSupabaseFromRequest>>;

export type ProductCard = {
  id: string;
  name: string;
  origin: string | null;
  priceFrom: string | null;
  photo: string | null;
};
export type Category = { slug: string; id: string; name: string };

const escapeLike = (s: string) =>
  s
    .replace(/[\\%_,()]/g, " ")
    .trim()
    .slice(0, 60);

/** Catégories actives, dans la langue demandée. La visibilité reste décidée par la base (RLS). */
export const loadCategories = async (
  client: SupabaseClient,
  locale: Locale,
): Promise<Category[]> => {
  const { data } = await client
    .from("categories")
    .select("id,slug,name_fr,name_ar")
    .order("name_fr");
  return (data ?? []).map((c) => ({
    id: String(c.id),
    slug: String(c.slug),
    name: String(locale === "ar" && c.name_ar ? c.name_ar : c.name_fr),
  }));
};

/**
 * Produits visibles pour le profil courant avec « à partir de » (plus petit prix des offres que la base laisse voir) et première photo.
 * Les montants restent des centimes exacts jusqu'à l'affichage.
 */
export const loadProductCards = async (
  client: SupabaseClient,
  locale: Locale,
  opts: { term?: string; categoryId?: string; limit: number },
): Promise<{ cards: ProductCard[]; error: boolean }> => {
  let query = client
    .from("products")
    .select("id,name_fr,name_ar,origin,store_id")
    .order("name_fr")
    .limit(opts.limit);
  const term = opts.term ? escapeLike(opts.term) : "";
  if (term) query = query.or(`name_fr.ilike.%${term}%,name_ar.ilike.%${term}%`);
  if (opts.categoryId) query = query.eq("category_id", opts.categoryId);
  const { data, error } = await query;
  if (error) return { cards: [], error: true };
  const rows = data ?? [];
  const ids = rows.map((r) => String(r.id));
  const [skus, photos, featured] = await Promise.all([
    ids.length ? client.from("skus").select("product_id,price_cents::text").in("product_id", ids) : null,
    ids.length
      ? client
          .from("product_photos")
          .select("product_id,storage_path,position")
          .in("product_id", ids)
          .order("position")
      : null,
    client.rpc("featured_store_ids"),
  ]);
  const min = new Map<string, bigint>();
  for (const s of skus?.data ?? []) {
    const raw = s.price_cents;
    if (typeof raw !== "string" || !/^\d+$/.test(raw)) return { cards: [], error: true };
    const cents = toCentimes(raw);
    const cur = min.get(String(s.product_id));
    if (cur === undefined || cents < cur) min.set(String(s.product_id), cents);
  }
  const photo = new Map<string, string>();
  for (const p of photos?.data ?? [])
    if (!photo.has(String(p.product_id))) photo.set(String(p.product_id), String(p.storage_path));
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const top = new Set((featured?.data ?? []) as unknown as string[]);
  // Boutiques mises en avant (option payante des producteurs) d'abord, puis ordre alphabétique.
  const sorted = [...rows].sort(
    (a, b) => Number(top.has(String(b.store_id))) - Number(top.has(String(a.store_id))),
  );
  const cards = sorted.map((r) => {
    const price = min.get(String(r.id));
    const path = photo.get(String(r.id));
    return {
      id: String(r.id),
      name: String(locale === "ar" && r.name_ar ? r.name_ar : r.name_fr),
      origin: r.origin ? String(r.origin) : null,
      priceFrom: price === undefined ? null : formatDinar(price, intlLocale(locale)),
      photo: path ? `${base}/storage/v1/object/public/produits/${path}` : null,
    };
  });
  return { cards, error: false };
};
