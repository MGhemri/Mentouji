import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";

// Communes d'une wilaya (référentiel public en lecture, filtré par la base). Réponse mise en cache : les données changent rarement.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const wilaya = new URL(req.url).searchParams.get("wilaya") ?? "";
  if (!/^\d{2}$/.test(wilaya) || !readPublicEnv()) return Response.json([], { status: 400 });
  const client = await serverSupabaseFromRequest();
  const { data, error } = await client
    .from("communes")
    .select("id,name_fr,name_ar")
    .eq("wilaya_code", wilaya)
    .order("name_fr");
  if (error) return Response.json([], { status: 502 });
  return Response.json(data ?? [], { headers: { "cache-control": "public, max-age=3600" } });
}
