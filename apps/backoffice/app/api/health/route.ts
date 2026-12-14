export const dynamic = "force-dynamic";

/** Contrôle de santé léger pour le déploiement : aucune base, aucun secret, aucune donnée personnelle. */
export const GET = () =>
  Response.json(
    { status: "ok", app: "backoffice", version: process.env.APP_VERSION ?? "dev" },
    { headers: { "Cache-Control": "no-store" } },
  );
