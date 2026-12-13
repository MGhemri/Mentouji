import type { NextRequest } from "next/server";
import { handleSignOut } from "@mentouji/auth-ssr/next";

export const dynamic = "force-dynamic";
export const POST = (request: NextRequest) =>
  handleSignOut(request, { redirectTo: "/fr/connexion" });
