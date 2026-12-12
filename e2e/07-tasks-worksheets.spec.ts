import { expect, test } from "@playwright/test";
import { STAFF, STATE_FILE, STATE_FILE_STAFF } from "./constants";

test.describe.configure({ mode: "serial" });

test("admin assigns a task; the employee reports progress; admin sees it", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/tasks");
  await p.getByLabel("Task").fill("E2E Check rebar spacing");
  const form = p.locator("form", { has: p.getByLabel("Task") });
  const emp = await form.locator("select[name=assigneeId] option", { hasText: STAFF.name }).getAttribute("value");
  await form.locator("select[name=assigneeId]").selectOption(emp!);
  await p.getByRole("button", { name: /Create|Assign|Add/ }).click();
  await expect(p.getByText("E2E Check rebar spacing").first()).toBeVisible();
  await a.close();

  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal");
  await page.getByRole("link", { name: /E2E Check rebar spacing/ }).first().click();
  await page.locator('input[name="pct"]').fill("50");
  await page.locator('input[name="note"]').first().fill("E2E half done");
  await page.getByRole("button", { name: "Report progress" }).click();
  await expect(page.getByText("E2E half done").first()).toBeVisible();
  await e.close();

  const b = await browser.newContext({ storageState: STATE_FILE });
  const ap = await b.newPage();
  await ap.goto("/dashboard/tasks");
  await ap.getByRole("link", { name: /E2E Check rebar spacing/ }).first().click();
  await expect(ap.getByText("E2E half done").first()).toBeVisible();
  await b.close();
});

test("an employee's worksheet is reviewed and approved; the hours reach the project's Labour tab", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal");
  await page.getByLabel("Hours worked").fill("7.5");
  const form = page.locator("form", { has: page.getByLabel("Hours worked") });
  await form.locator("select[name=projectId]").selectOption({ index: 1 });
  await form.getByLabel("What did you do today?").fill("E2E shuttering and rebar");
  await page.getByRole("button", { name: "Submit report" }).click();
  await expect(page.getByText("E2E shuttering and rebar").first()).toBeVisible();
  await e.close();

  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/worksheets?status=SUBMITTED");
  p.once("dialog", (d) => void d.accept());
  await p.getByRole("button", { name: "Approve" }).first().click();
  await expect(p.getByText("No worksheets", { exact: false }).or(p.getByText(/nothing|No reports/i)).first()).toBeVisible({ timeout: 5000 }).catch(() => undefined);
  await p.goto("/dashboard/worksheets?status=APPROVED");
  await expect(p.getByText("E2E Site Engineer").first()).toBeVisible();
  await p.goto("/dashboard/projects");
  await p.getByRole("link", { name: /E2E Tower Block/ }).click();
  await p.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Labour" }).click();
  await expect(p.getByText(/7\.50 h/).first()).toBeVisible();
  await a.close();
});