import { expect, test } from "@playwright/test";
import { STATE_FILE } from "./constants";

test.use({ storageState: STATE_FILE });
test.describe.configure({ mode: "serial" });

test("stock: receive, issue to a project, never below zero, adjustments need a reason", async ({ page }) => {
  await page.goto("/dashboard/inventory/new");
  await page.getByLabel("Material").fill("E2E Cement");
  await page.getByLabel("Unit").fill("bag");
  await page.getByLabel("Reorder level").fill("10");
  await page.getByRole("button", { name: /Create|Save|Add/ }).click();
  await page.waitForURL(/\/dashboard\/inventory\/(?!new$)[a-z0-9]+$/);
  const url = page.url();

  const move = async (kind: string, qty: string, extra: Record<string, string> = {}) => {
    await page.getByRole("combobox", { name: "Movement", exact: true }).selectOption(kind);
    await page.getByLabel(/Quantity/).fill(qty);
    for (const [name, value] of Object.entries(extra)) {
      const el = page.locator(`[name="${name}"]`);
      if (name === "projectId") await el.selectOption({ value: (await el.locator("option", { hasText: "E2E Tower Block" }).getAttribute("value"))! }); else await el.fill(value);
    }
    await page.getByRole("button", { name: "Record movement" }).click();
  };

  await move("RECEIVE", "100", { unitCost: "1250.50" });
  await expect(page.getByText("Recorded")).toBeVisible();
  await expect(page.getByText(/\b100\b/).first()).toBeVisible();
  await move("ISSUE", "30", { projectId: "x" });
  await expect(page.getByText("Recorded")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/\b70\b/).first()).toBeVisible();

  await move("ISSUE", "500", { projectId: "x" });
  await expect(page.getByRole("status").filter({ hasText: /enough stock/i })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/\b70\b/).first()).toBeVisible(); // unchanged

  await move("ADJUST_DOWN", "1");
  await expect(page.getByRole("status").filter({ hasText: /why the stock is being adjusted/i })).toBeVisible();

  await page.goto("/dashboard/projects");
  await page.getByRole("link", { name: /E2E Tower Block/ }).click();
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Materials" }).click();
  await expect(page.getByText("E2E Cement").first()).toBeVisible();
  await expect(page.getByText(/30 bag/).first()).toBeVisible();
  expect(url).toContain("/dashboard/inventory/");
});

test("quotation: exact totals, send locks it, accept, convert to one project only", async ({ page }) => {
  await page.goto("/dashboard/quotations/new");
  await page.getByLabel(/Title/).fill("E2E Boundary wall quotation");
  const party = page.locator("select[name=party]");
  await party.selectOption({ index: 1 });
  await page.getByLabel("Description 1").fill("Brick masonry");
  await page.getByLabel("Unit 1").fill("sq ft");
  await page.getByLabel("Quantity 1").fill("10");
  await page.getByLabel("Unit price 1").fill("1500.50");
  await page.getByLabel(/Tax/).fill("5");
  await expect(page.getByText("15,755.25").first()).toBeVisible(); // 15,005.00 + 5% = 15,755.25
  await page.getByRole("button", { name: /Create|Save/ }).click();
  await page.waitForURL(/\/dashboard\/quotations\/(?!new$)[a-z0-9]+$/);
  await expect(page.getByText("15,755.25").first()).toBeVisible();

  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByRole("button", { name: "Mark as sent" })).toHaveCount(0);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Accepted" }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Create project" }).click();
  const link = page.getByRole("link", { name: /^PR-\d+/ });
  await expect(link).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Create project" })).toHaveCount(0); // converts once
  await link.click();
  await page.waitForURL(/\/dashboard\/projects\/(?!new$)[a-z0-9]+$/);
  await expect(page.getByText("15,755.25").first()).toBeVisible();
});