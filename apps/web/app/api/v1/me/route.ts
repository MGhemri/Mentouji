import { guard, resolveSession } from "@mentouji/auth-ssr";
import { readPublicEnv, serverSupabaseFromRequest } from "@mentouji/auth-ssr/next";
import { fail, ok, requestIdOf } from "../../../../lib/v1";

export const dynamic = "force-dynamic";

/** Identité vérifiée côté serveur d'authentification ; rôles lus sous RLS (les siens uniquement). */
export const GET = async (request: Request) => {
  const rid = requestIdOf(request);
  if (!readPublicEnv()) return fail("internal", "Service indisponible.", rid);
  const client = await serverSupabaseFromRequest();
  const out = guard(await resolveSession(client), { requireMfa: false });
  if (!out.allow)
    return out.reason === "unavailable"
      ? fail("internal", "Service indisponible.", rid)
      : fail("unauthenticated", "Authentification requise.", rid);
  const { data: roles } = await client
    .from("role_assignments")
    .select("role,scope_type,scope_id")
    .eq("user_id", out.user.id)
    .is("revoked_at", null);
  return ok({ id: out.user.id, email: out.user.email, roles: roles ?? [] }, rid);
};
