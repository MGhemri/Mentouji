import { defineConfig } from "@playwright/test";

// Serveurs de production locaux (builds statiques) : web :3000, back-office :3001.
// Chromium : navigateur géré par Playwright; PLAYWRIGHT_CHROMIUM_EXECUTABLE permet d'utiliser un binaire existant.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  retries: 0,
  reporter: [["list"]],
  use: { launchOptions: executablePath ? { executablePath } : {} },
  // E2E_STACK=1 : parcours d'authentification sur la vraie pile Supabase (le web est démarré par le workflow avec son environnement).
  webServer: process.env.E2E_STACK
    ? []
    : [
        {
          command: "pnpm --filter @mentouji/web start",
          url: "http://localhost:3000/fr",
          reuseExistingServer: true,
          timeout: 60_000,
        },
        {
          command: "pnpm --filter @mentouji/backoffice start",
          url: "http://localhost:3001/fr",
          reuseExistingServer: true,
          timeout: 60_000,
        },
      ],
  testIgnore: process.env.E2E_STACK
    ? ["**/smoke.spec.ts"]
    : [
        "**/auth-stack.spec.ts",
        "**/journey-stack.spec.ts",
        "**/seller-stack.spec.ts",
        "**/quotes-stack.spec.ts",
        "**/backoffice-stack.spec.ts",
        "**/logistics-stack.spec.ts",
        "**/returns-stack.spec.ts",
        "**/documents-stack.spec.ts",
        "**/return-rules-stack.spec.ts",
        "**/payments-stack.spec.ts",
        "**/settings-stack.spec.ts",
        "**/seller-orders-stack.spec.ts",
        "**/billing-stack.spec.ts",
        "**/rfq-compare-stack.spec.ts",
        "**/pages-stack.spec.ts",
      ],
});
