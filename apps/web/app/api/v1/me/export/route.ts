import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { fail, failDb, ok, requestIdOf } from "../../../../../lib/v1";

export const dynamic = "force-dynamic";

/** Export des données personnelles de l'utilisateur connecté (droit d'accès) ; opération auditée en base. */
export const GET = async (request: Request) => {
  const rid = requestIdOf(request);
  if (!readPublicEnv()) return fail("internal", "Service indisponible.", rid);
  const client = await serverSupabaseFromRequest();
  if (!guard(await resolveSession(client), { requireMfa: false }).allow)
    return fail("unauthenticated", "Authentification requise.", rid);
  const { data, error } = await client.rpc("account_export");
  if (error) return failDb(error, rid);
  return ok(data, rid);
};
