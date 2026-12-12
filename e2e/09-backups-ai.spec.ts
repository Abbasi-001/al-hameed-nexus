import { expect, test } from "@playwright/test";
import { STATE_FILE, STATE_FILE_STAFF } from "./constants";

test.describe.configure({ mode: "serial" });
const FAKE_KEY = "sk-e2e-FAKE-not-a-real-key-0001";

test("backup: create an encrypted backup and verify it", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/backups");
  await expect(page.getByRole("alert").filter({ hasText: "No backup exists yet" })).toBeVisible();
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Backup created|failed|pg_dump/i })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("status")).toContainText("Backup created");
  await page.reload();
  await expect(page.getByText(/Latest backup:/)).toBeVisible();
  await page.getByRole("button", { name: "Verify" }).first().click();
  await expect(page.getByText(/OK · \d+ rows · \d+ files/)).toBeVisible({ timeout: 60_000 });
  await a.close();
});

test("AI: a loopback base URL is refused and a fake key is never echoed back", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/ai");
  const form = page.locator("form", { has: page.locator('input[name="apiKey"]') }).last();
  await form.locator("select[name=kind]").selectOption("OPENAI_COMPATIBLE");
  await form.locator('input[name="label"]').fill("E2E fake");
  await form.locator('input[name="model"]').fill("e2e-model");
  await form.locator('input[name="baseUrl"]').fill("http://127.0.0.1:9");
  await form.locator('input[name="apiKey"]').fill(FAKE_KEY);
  await form.getByRole("button", { name: "Save provider" }).click();
  await expect(form.getByRole("status")).toContainText(/Private|local|https|blocked/i);
  expect(await page.content()).not.toContain(FAKE_KEY);
  await page.reload();
  expect(await page.content()).not.toContain(FAKE_KEY);
  await a.close();
});

test("AI: a public https provider saves, the key is hidden afterwards, and the API never returns it", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/ai");
  const form = page.locator("form", { has: page.locator('input[name="apiKey"]') }).last();
  await form.locator("select[name=kind]").selectOption("OPENAI_COMPATIBLE");
  await form.locator('input[name="label"]').fill("E2E public fake");
  await form.locator('input[name="model"]').fill("e2e-model");
  await form.locator('input[name="baseUrl"]').fill("https://example.com/api"); // saving makes no network call
  await form.locator('input[name="apiKey"]').fill(FAKE_KEY);
  await form.getByRole("button", { name: "Save provider" }).click();
  await expect(form.getByRole("status")).toContainText("Provider saved");
  await page.reload();
  await expect(page.getByText("E2E public fake").first()).toBeVisible();
  expect(await page.content()).not.toContain(FAKE_KEY);
  const list = await page.request.get("/api/ai/providers");
  if (list.ok()) expect(await list.text()).not.toContain(FAKE_KEY);
  await a.close();
});

test("an employee cannot open backups or AI settings", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const p = await e.newPage();
  for (const path of ["/dashboard/backups", "/dashboard/ai"]) { await p.goto(path); await expect(p, path).toHaveURL(/\/portal/); }
  for (const api of ["/api/backups", "/api/ai/providers"]) expect([401, 403, 404, 405], api).toContain((await e.request.get(api)).status());
  expect([401, 403, 404, 405]).toContain((await e.request.post("/api/backups", { data: {}, headers: { origin: "http://127.0.0.1:3200" } })).status());
  await e.close();
});