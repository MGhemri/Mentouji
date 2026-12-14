import path from "node:path";
import type { NextConfig } from "next";

// Politique de contenu : tout est servi par le site lui-même (polices et logos auto-hébergés, aucun CDN).
// 'unsafe-inline' (scripts/styles) reste nécessaire au rendu Next sans nonce : limite documentée (ADR 0005), à lever avec un CSP à nonce en E2.
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'" +
    (process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"),
  "style-src 'self' 'unsafe-inline'",
  // Photos de produits : stockage public de Supabase (même origine que l'API), sinon le navigateur les bloque.
  `img-src 'self' data: ${supabase}`.trim(),
  "font-src 'self'",
  `connect-src 'self' ${supabase}`.trim(),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  // Déploiement autonome (workflow deploy-staging) : activé uniquement sur demande, le développement et la CI gardent `next start`.
  ...(process.env.NEXT_OUTPUT === "standalone"
    ? { output: "standalone" as const, outputFileTracingRoot: path.join(__dirname, "../..") }
    : {}),
  transpilePackages: [
    "@mentouji/auth-ssr",
    "@mentouji/brand",
    "@mentouji/design-tokens",
    "@mentouji/domain",
    "@mentouji/i18n",
    "@mentouji/ui",
  ],
  poweredByHeader: false,
  // Justificatifs de dossier : 10 Mo maximum (réglage en base) ; la limite des actions serveur doit les laisser passer.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  async redirects() {
    return [{ source: "/", destination: "/fr", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};
export default config;
