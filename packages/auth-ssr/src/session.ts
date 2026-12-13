import type { SupabaseClient, User } from "@supabase/supabase-js";

export type AuthResult =
  | { status: "authenticated"; user: User; aal: "aal1" | "aal2" }
  | { status: "anonymous" }
  | { status: "error"; message: string };

/**
 * Identité vérifiée **auprès du serveur d'authentification** (`getUser`), jamais déduite du seul cookie :
 * un cookie falsifié, expiré ou révoqué donne `anonymous`. Déclenche aussi le renouvellement du jeton.
 */
export const resolveSession = async (client: SupabaseClient): Promise<AuthResult> => {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    const transient =
      error && "status" in error && typeof error.status === "number" && error.status >= 500;
    return transient ? { status: "error", message: "auth_unavailable" } : { status: "anonymous" };
  }
  const { data: aalData } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  return {
    status: "authenticated",
    user: data.user,
    aal: aalData?.currentLevel === "aal2" ? "aal2" : "aal1",
  };
};

export type GuardOutcome =
  | { allow: true; user: User }
  | { allow: false; reason: "unauthenticated" | "mfa_required" | "unavailable" };

/** Garde serveur : refuse par défaut. `requireMfa` pour les rôles internes (aal2). Les droits fins restent évalués en base. */
export const guard = (auth: AuthResult, opts: { requireMfa: boolean }): GuardOutcome => {
  if (auth.status === "error") return { allow: false, reason: "unavailable" };
  if (auth.status !== "authenticated") return { allow: false, reason: "unauthenticated" };
  if (opts.requireMfa && auth.aal !== "aal2") return { allow: false, reason: "mfa_required" };
  return { allow: true, user: auth.user };
};
