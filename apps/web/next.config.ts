import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: [
    "@mentouji/auth-ssr",
    "@mentouji/brand",
    "@mentouji/design-tokens",
    "@mentouji/domain",
    "@mentouji/i18n",
    "@mentouji/ui",
  ],
  poweredByHeader: false,
  async redirects() {
    return [{ source: "/", destination: "/fr", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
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
