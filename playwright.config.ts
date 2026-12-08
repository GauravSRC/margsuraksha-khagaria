import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT || 3177);
const production = process.env.PLAYWRIGHT_PRODUCTION === "1";
const external = process.env.PLAYWRIGHT_EXTERNAL_SERVER === "1";
const baseURL = "http://127.0.0.1:" + port;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  expect: { timeout: 12_000 },
  workers: 1,
  reporter: "list",
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: external ? undefined : {
    command: "npm run " + (production ? "start" : "dev") + " -- --hostname 127.0.0.1 --port " + port,
    url: baseURL + "/demo",
    timeout: 120_000,
    reuseExistingServer: false,
    env: { MARGSURAKSHA_TEST_SUPABASE_SECRET_KEY: "" },
  },
});
