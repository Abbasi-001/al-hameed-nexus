import { expect, test } from "@playwright/test";
import { STATE_FILE, STATE_FILE_STAFF, TINY_PNG } from "./constants";

test.describe.configure({ mode: "serial" });

let docHref = "";

test("a photo uploads to a project, shows in the gallery, and downloads byte-for-byte", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/documents");
  const form = page.locator("form", { has: page.locator('input[type="file"]') });
  await form.locator('input[type="file"]').setInputFiles({ name: "e2e-site-photo.png", mimeType: "image/png", buffer: TINY_PNG });
  await form.locator("select[name=category]").selectOption("PHOTO");
  const value = await form.locator("select[name=projectId] option", { hasText: "E2E Tower Block" }).getAttribute("value");
  await form.locator("select[name=projectId]").selectOption(value!);
  await form.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Uploaded 1 file(s)")).toBeVisible();

  await page.goto("/dashboard/documents?category=PHOTO");
  docHref = (await page.locator('a[href^="/api/documents/"]').first().getAttribute("href"))!.split("?")[0]!;
  expect(docHref).toMatch(/^\/api\/documents\/[a-z0-9]+$/);

  const res = await page.request.get(docHref);
  expect(res.status()).toBe(200);
  expect(Buffer.compare(await res.body(), TINY_PNG)).toBe(0);
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  await a.close();
});

test("a file whose content does not match its name is refused", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/documents");
  const form = page.locator("form", { has: page.locator('input[type="file"]') });
  await form.locator('input[type="file"]').setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<script>alert(1)</script>") });
  await form.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText(/Uploaded 1 file/)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /./ }).first()).toBeVisible();
  await a.close();
});

test("an employee cannot fetch or list company documents", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  expect([401, 403, 404]).toContain((await e.request.get(docHref)).status());
  const p = await e.newPage();
  await p.goto("/dashboard/documents");
  await expect(p).toHaveURL(/\/portal/);
  await e.close();
});

test("the project's files tab lists the photo", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/projects");
  await p.getByRole("link", { name: /E2E Tower Block/ }).click();
  await p.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Files/ }).click();
  await expect(p.getByText("Files and photos (1)")).toBeVisible();
  await expect(p.locator(`a[href^="/api/documents/"]`).first()).toBeVisible();
  await a.close();
});