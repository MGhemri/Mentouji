import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  httpStatusFor,
  mapDbError,
  requestIdFrom,
  toErrorBody,
  type ApiErrorCode,
} from "@mentouji/domain";

/** Enveloppe commune de l'API /v1 : identifiant de requête, erreurs stables, jamais de détail interne, pas de mise en cache des données privées. */
export const requestIdOf = (request: Request) =>
  requestIdFrom(request.headers.get("x-request-id"), () => randomUUID());

const headers = (requestId: string) => ({
  "x-request-id": requestId,
  "cache-control": "no-store",
});

export const ok = (data: unknown, requestId: string, init?: { status?: number; meta?: object }) =>
  NextResponse.json(
    { data, ...(init?.meta ? { meta: init.meta } : {}) },
    { status: init?.status ?? 200, headers: headers(requestId) },
  );

export const fail = (code: ApiErrorCode, message: string, requestId: string) =>
  NextResponse.json(toErrorBody(code, message, requestId), {
    status: httpStatusFor(code),
    headers: headers(requestId),
  });

export const failDb = (
  error: { code?: string; message: string },
  requestId: string,
): NextResponse => fail(mapDbError(error.code, error.message), error.message, requestId);
