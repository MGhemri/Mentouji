import type { NextRequest } from "next/server";
import { refreshSessionProxy } from "@mentouji/auth-ssr/next";

export const proxy = (request: NextRequest) => refreshSessionProxy(request);

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/health|brand/|fonts/|favicon.ico).*)"],
};
