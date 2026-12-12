import { expect, test } from "@playwright/test";
import { ADMIN2, ORIGIN, STATE_FILE, STATE_FILE_2 } from "./constants";

test.describe.configure({ mode: "serial" });

let entryUrl = "";

test("a second administrator joins through a one-time invitation link", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/users");
  await page.getByLabel("Administrator email").fill(ADMIN2.email);
  await page.getByRole("button", { name: "Invite administrator" }).click();
  const link = (await page.locator("code").first().innerText()).trim();
  expect(link).toContain("/accept-invite");
  await a.close();

  const b = await browser.newContext();
  const p2 = await b.newPage();
  await p2.goto(link);
  await p2.getByLabel("Full name").fill(ADMIN2.name);
  await p2.getByLabel("Username").fill(ADMIN2.username);
  await p2.locator('input[name="password"]').fill(ADMIN2.password);
  await p2.locator('input[name="confirmPassword"]').fill(ADMIN2.password);
  await p2.getByRole("button", { name: "Create my account" }).click();
  await p2.waitForURL(/\/dashboard|\/login/);
  if (/\/login/.test(p2.url())) {
    await p2.getByLabel("Username or email").fill(ADMIN2.username);
    await p2.getByLabel("Password").fill(ADMIN2.password);
    await p2.getByRole("button", { name: "Sign in" }).click();
    await p2.waitForURL(/\/dashboard/);
  }
  await b.storageState({ path: STATE_FILE_2 });
  // the link works once only
  await b.close();
  const c = await browser.newContext();
  const again = await c.newPage();
  await again.goto(link);
  await again.getByLabel("Full name").fill("Replay Person");
  await again.getByLabel("Username").fill("e2ereplay");
  await again.locator('input[name="password"]').fill("E2e-Replay-Passw0rd!x");
  await again.locator('input[name="confirmPassword"]').fill("E2e-Replay-Passw0rd!x");
  await again.getByRole("button", { name: "Create my account" }).click();
  await expect(again.getByRole("alert").first()).toBeVisible();
  await expect(again).toHaveURL(/accept-invite/);
  await c.close();
});

test("an income entry stays pending, cannot be approved by its maker, and posts when the other admin approves", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/finance/new");
  await page.getByLabel("Amount (PKR)").fill("250000.00");
  await page.getByLabel("Description").fill("E2E advance payment");
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await page.waitForURL(/\/dashboard\/finance\/(?!new$)[a-z0-9]+$/);
  entryUrl = page.url();
  await expect(page.getByText("Pending approval").first()).toBeVisible();

  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("alert")).toBeVisible(); // maker-checker: refused (self-approval limit is 0)
  await page.reload();
  await expect(page.getByText("Pending approval").first()).toBeVisible();
  await a.close();

  const b = await browser.newContext({ storageState: STATE_FILE_2 });
  const p2 = await b.newPage();
  await p2.goto(entryUrl);
  p2.once("dialog", (d) => void d.accept());
  await p2.getByRole("button", { name: "Approve" }).click();
  await expect(p2.getByText("Posted").first()).toBeVisible();
  await b.close();
});

test("only the posted entry shows in the ledger totals and the P&L report", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard");
  await expect(page.getByText("PKR 250,000.00").first()).toBeVisible();
  const csv = await page.request.get("/api/reports/pnl?format=csv");
  expect(await csv.text()).toContain("250000");
  await a.close();
});

test("a posted entry is reversed only after a different administrator approves", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto(entryUrl);
  page.once("dialog", (d) => void d.accept("E2E wrong customer"));
  await page.getByRole("button", { name: "Request reversal" }).click();
  await expect(page.getByText(/Reversal requested and waiting/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve reversal" })).toHaveCount(0); // requester cannot approve
  await a.close();

  const b = await browser.newContext({ storageState: STATE_FILE_2 });
  const p2 = await b.newPage();
  await p2.goto(entryUrl);
  p2.once("dialog", (d) => void d.accept());
  await p2.getByRole("button", { name: "Approve reversal" }).click();
  await expect(p2.getByText(/This entry was reversed by/)).toBeVisible();
  await p2.goto("/dashboard");
  await expect(p2.getByText("PKR 250,000.00")).toHaveCount(0); // revenue is back to zero after the mirror entry
  await b.close();
});

test("API refuses cross-origin writes and unknown entries", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const bad = await a.request.post("/api/finance/entries", { data: { kind: "income" }, headers: { origin: "http://evil.example" } });
  expect(bad.status()).toBeGreaterThanOrEqual(400);
  expect(bad.status()).toBeLessThan(500);
  const missing = await a.request.get(`${ORIGIN}/dashboard/finance/does-not-exist`);
  expect(missing.status()).toBe(404);
  await a.close();
});