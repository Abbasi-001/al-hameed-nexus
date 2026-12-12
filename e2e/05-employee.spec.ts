import { expect, test } from "@playwright/test";
import { ADMIN, STAFF, STATE_FILE, STATE_FILE_STAFF } from "./constants";

test.describe.configure({ mode: "serial" });

test("an employee registers, stays locked out until approved, and is approved by the administrator", async ({ browser }) => {
  const e = await browser.newContext();
  const page = await e.newPage();
  await page.goto("/register");
  await page.getByLabel("Full name").fill(STAFF.name);
  await page.getByLabel("Username").fill(STAFF.username);
  await page.getByLabel("Email").fill(STAFF.email);
  await page.getByLabel("Phone number").fill(STAFF.phone);
  await page.getByLabel("Department / job role").fill("Site engineering");
  await page.locator('input[name="password"]').fill(STAFF.password);
  await page.locator('input[name="confirmPassword"]').fill(STAFF.password);
  await page.getByRole("button", { name: "Request account" }).click();
  await expect(page.getByRole("status").or(page.getByText(/pending|approv/i)).first()).toBeVisible();

  await page.goto("/login");
  await page.getByLabel("Username or email").fill(STAFF.username);
  await page.getByLabel("Password").fill(STAFF.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible(); // cannot sign in before approval
  await e.close();

  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/approvals");
  await expect(p.getByRole("cell", { name: new RegExp(STAFF.name) })).toBeVisible();
  p.once("dialog", (d) => void d.accept());
  await p.getByRole("button", { name: "Approve" }).click();
  await expect(p.getByText("No registrations are waiting.")).toBeVisible();
  await a.close();
});

test("the approved employee lands in the portal and can never open admin pages or financial data", async ({ browser }) => {
  const e = await browser.newContext();
  const page = await e.newPage();
  await page.goto("/login");
  await page.getByLabel("Username or email").fill(STAFF.username);
  await page.getByLabel("Password").fill(STAFF.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/portal|\/dashboard/);
  await expect(page).toHaveURL(/\/portal/);
  await expect(page.getByRole("heading", { name: /E2E Site Engineer|Welcome|Portal/i }).first()).toBeVisible();
  await e.storageState({ path: STATE_FILE_STAFF });
  for (const path of ["/dashboard", "/dashboard/finance", "/dashboard/clients", "/dashboard/users", "/dashboard/client-hunter", "/dashboard/backups"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/portal/);
  }
  for (const api of ["/api/reports/pnl?format=csv", "/api/reports/trial-balance?format=pdf", "/api/clients/export"]) {
    expect([401, 403], api).toContain((await e.request.get(api)).status());
  }
  const write = await e.request.post("/api/finance/entries", { data: { kind: "income", amount: "1", description: "x", idempotencyKey: "00000000-0000-4000-8000-000000000001" }, headers: { origin: "http://127.0.0.1:3200" } });
  expect([401, 403]).toContain(write.status());
  const lead = await e.request.post("/api/client-hunter/import", { data: { csv: "name\nIntruder Person" }, headers: { origin: "http://127.0.0.1:3200" } });
  expect([401, 403]).toContain(lead.status());
  await e.close();
});

test("an employee sees only assigned projects and posts a site update the admin can read", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/projects/new");
  await p.getByLabel("Project name").fill("E2E Hidden Project");
  await p.getByRole("button", { name: "Create project" }).click();
  await p.waitForURL(/\/dashboard\/projects\/(?!new$)[a-z0-9]+$/);
  await p.goto("/dashboard/projects");
  await p.getByRole("link", { name: /E2E Tower Block/ }).click();
  const value = await p.locator("select[name=employeeId] option", { hasText: STAFF.name }).getAttribute("value");
  await p.locator("select[name=employeeId]").selectOption(value!);
  await p.getByRole("button", { name: "Assign" }).click();
  await expect(p.getByText(STAFF.name).first()).toBeVisible();
  await a.close();

  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal");
  await expect(page.getByText("E2E Tower Block").first()).toBeVisible();
  await expect(page.getByText("E2E Hidden Project")).toHaveCount(0);
  await expect(page.getByText("PKR 12,500,000")).toHaveCount(0); // no contract value for employees
  await page.getByLabel(/What is happening on site/).fill("E2E: shuttering of slab 2 finished");
  await page.getByRole("button", { name: "Post update" }).click();
  await expect(page.getByText("E2E: shuttering of slab 2 finished").first()).toBeVisible();
  await e.close();

  const b = await browser.newContext({ storageState: STATE_FILE });
  const ap = await b.newPage();
  await ap.goto("/dashboard/activity");
  await expect(ap.getByText("E2E: shuttering of slab 2 finished")).toBeVisible();
  await ap.goto("/dashboard/projects");
  await expect(ap.getByText("E2E Hidden Project")).toBeVisible();
  await b.close();
});

test("the administrator account keeps working and the setup user is unaffected", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username or email").fill(ADMIN.username);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
});