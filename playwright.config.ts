import { defineConfig } from "@playwright/test";
import { E2E_BASE } from "./e2e/constants";

// Uses the Microsoft Edge that ships with Windows (no browser download). On another OS set E2E_CHANNEL=chrome.
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: E2E_BASE, channel: process.env.E2E_CHANNEL ?? "msedge", headless: true, trace: "retain-on-failure", screenshot: "only-on-failure" },
  outputDir: "e2e/.results",
  webServer: { command: "node e2e/server.mjs", url: `${E2E_BASE}/api/health`, timeout: 180_000, reuseExistingServer: false, stdout: "ignore", stderr: "pipe" },
});