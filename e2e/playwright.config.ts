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
  webServer: [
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
});
