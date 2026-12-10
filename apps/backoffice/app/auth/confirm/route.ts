import type { NextRequest } from "next/server";
import { handleEmailConfirm } from "@mentouji/auth-ssr/next";

export const dynamic = "force-dynamic";
export const GET = (request: NextRequest) =>
  handleEmailConfirm(request, { defaultNext: "/fr", errorPath: "/fr/connexion?erreur=lien" });
