import { parsePage } from "@mentouji/domain";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { fail, failDb, ok, requestIdOf } from "../../../../lib/v1";

export const dynamic = "force-dynamic";

const SORTABLE = ["created_at", "name_fr"] as const;
const escapeLike = (s: string) =>
  s
    .replace(/[\\%_,()]/g, " ")
    .trim()
    .slice(0, 60);

/** Catalogue public paginé : seuls les produits actifs de boutiques actives sont visibles (RLS) ; l'audience des SKU est filtrée par la base. */
export const GET = async (request: Request) => {
  const rid = requestIdOf(request);
  if (!readPublicEnv()) return fail("internal", "Service indisponible.", rid);
  const params = Object.fromEntries(new URL(request.url).searchParams) as Record<string, string>;
  const parsed = parsePage(params, {
    maxLimit: 50,
    defaultLimit: 20,
    sortable: SORTABLE,
    defaultSort: "created_at",
  });
  if (!parsed.ok) return fail("validation_failed", parsed.message, rid);
  const { page } = parsed;
  const client = await serverSupabaseFromRequest();
  let query = client
    .from("products")
    .select("id,name_fr,name_ar,origin,created_at", { count: "exact" })
    .order(page.sort, { ascending: page.dir === "asc" })
    .range(page.offset, page.offset + page.limit - 1);
  const term = params.q ? escapeLike(params.q) : "";
  if (term) query = query.or(`name_fr.ilike.%${term}%,name_ar.ilike.%${term}%`);
  const { data, error, count } = await query;
  if (error) return failDb(error, rid);
  return ok(data ?? [], rid, {
    meta: { limit: page.limit, offset: page.offset, total: count ?? null },
  });
};
