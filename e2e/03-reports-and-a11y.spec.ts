import { expect, test } from "@playwright/test";
import { STATE_FILE } from "./constants";

test.use({ storageState: STATE_FILE });

test("report exports download as CSV, Excel and PDF with the right file signatures", async ({ page }) => {
  const get = async (format: string) => (await page.request.get(`/api/reports/pnl?format=${format}`));
  const csv = await get("csv");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-disposition"]).toContain("pnl.csv");
  expect(csv.headers()["cache-control"]).toBe("no-store");
  const xlsx = await get("xlsx");
  expect(xlsx.status()).toBe(200);
  expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  const pdf = await get("pdf");
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await get("exe")).status()).toBe(400);
});

test("keyboard users can skip to the main content; the page has one h1 and labelled landmarks", async ({ page }) => {
  await page.goto("/dashboard/leads");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(1); // the phone copy is hidden on desktop
});

test("on a phone the menu opens, marks the current page, and Escape closes it", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/dashboard/clients");
  const toggle = page.getByRole("button", { name: "Open menu" });
  await toggle.click();
  await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#mobile-nav a[aria-current=page]")).toHaveText(/Clients/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1); // no sideways scrolling on a 375px screen
});

test("service worker, manifest and offline page are served", async ({ page }) => {
  expect((await page.request.get("/manifest.webmanifest")).headers()["content-type"]).toContain("manifest+json");
  const sw = await page.request.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(sw.headers()["cache-control"]).toContain("no-cache");
  expect((await page.request.get("/offline.html")).status()).toBe(200);
});