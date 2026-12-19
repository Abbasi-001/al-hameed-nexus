import { expect, test } from "@playwright/test";
import { ORIGIN, STAFF, STATE_FILE, STATE_FILE_STAFF } from "./constants";

test.describe.configure({ mode: "serial" });

const monthNow = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);

test("an employee marks Present, then asks for leave with a reason; the admin rejects it and the day becomes Absent", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal?tab=attendance");
  await expect(page.getByRole("heading", { name: "My attendance" })).toBeVisible();
  await expect(page.getByTestId("attendance-today")).toContainText("not marked yet");
  await page.getByRole("button", { name: "Present", exact: true }).click();
  await expect(page.getByTestId("attendance-today")).toContainText("Present");

  // Present is also the check-in: the time is saved, then Check out saves the leaving time.
  await expect(page.getByTestId("attendance-times")).toContainText(/In \d{2}:\d{2} · Out not yet/);
  await page.getByRole("button", { name: "Check out" }).click();
  await expect(page.getByTestId("attendance-times")).toContainText(/In \d{2}:\d{2} · Out \d{2}:\d{2}/);
  await expect(page.getByRole("button", { name: "Check out" })).toHaveCount(0);
  {
    const a0 = await browser.newContext({ storageState: STATE_FILE });
    const adminPage = await a0.newPage();
    await adminPage.goto("/dashboard/attendance");
    const today = adminPage.getByTestId("today-board").getByRole("row", { name: new RegExp(STAFF.name) });
    await expect(today).toContainText(/\d{2}:\d{2}.*\d{2}:\d{2}/);
    await a0.close();
  }

  // Leave must carry a reason: the browser refuses an empty one before anything is sent.
  await page.getByRole("button", { name: "Request leave" }).click();
  await expect(page.getByTestId("attendance-today")).toContainText("Present");
  await page.getByLabel(/Why do you need leave/).fill("E2E family event");
  await page.getByRole("button", { name: "Request leave" }).click();
  await expect(page.getByTestId("attendance-today")).toContainText("Leave — waiting for approval");

  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/approvals");
  await expect(p.getByRole("heading", { name: "Leave requests (1)" })).toBeVisible();
  await expect(p.getByText("Reason: E2E family event")).toBeVisible();
  p.once("dialog", (d) => void d.accept());
  await p.getByRole("button", { name: "Reject" }).first().click();
  await expect(p.getByRole("heading", { name: "Leave requests (0)" })).toBeVisible();
  await a.close();

  await page.reload();
  await expect(page.getByTestId("attendance-today")).toContainText("Absent (leave not approved)");
  await expect(page.getByText("An administrator has already decided today")).toBeVisible();
  await expect(page.getByRole("button", { name: "Present", exact: true })).toHaveCount(0);
  await page.goto("/portal"); // notifications live on the Overview tab
  await expect(page.getByText(/was not approved/).first()).toBeVisible(); // the notification
  await e.close();
});

test("the admin sees the month, corrects the day with a reason, and approved leave shows to the employee", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/attendance");
  await expect(p.getByRole("heading", { name: "Attendance" })).toBeVisible();
  const row = p.getByRole("row", { name: new RegExp(STAFF.name) }).first();
  await expect(row).toBeVisible();
  await expect(p.getByRole("region", { name: "Day by day" }).getByRole("cell", { name: "Absent (leave not approved)" })).toBeVisible();

  await p.locator("select[name=status]").first().selectOption("ABSENT");
  await p.getByRole("button", { name: "Show" }).click();
  await expect(p.getByRole("region", { name: "Day by day" }).getByRole("cell", { name: "Absent (leave not approved)" })).toBeVisible();

  const csv = await a.request.get(`/api/attendance/export?month=${monthNow()}`);
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain(STAFF.name);

  // A correction needs a reason (the browser blocks an empty one), then it is saved and shown.
  const form = p.locator("form").filter({ has: p.getByRole("button", { name: "Save correction" }) });
  const value = await form.locator("select[name=userId] option", { hasText: STAFF.name }).getAttribute("value");
  await form.locator("select[name=userId]").selectOption(value!);
  await form.locator("select[name=status]").selectOption("LEAVE");
  await form.locator("textarea[name=reason]").fill("E2E gate register shows approved leave");
  await form.getByRole("button", { name: "Save correction" }).click();
  await expect(form.getByRole("status")).toContainText("Saved");
  await p.goto("/dashboard/attendance"); // the earlier "Absent" filter is cleared
  await expect(p.getByRole("region", { name: "Day by day" }).getByRole("cell", { name: "Leave (approved)" }).first()).toBeVisible();
  await a.close();

  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal?tab=attendance");
  await expect(page.getByTestId("attendance-today")).toContainText("Leave (approved)");
  await expect(page.getByText(/corrected: E2E gate register/)).toBeVisible();
  await e.close();
});

test("an employee can never reach attendance or salary admin pages, other people's data, or the CSV export", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  for (const path of ["/dashboard/attendance", "/dashboard/salary"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/portal/);
  }
  expect((await e.request.get(`/api/attendance/export?month=${monthNow()}`)).status()).toBe(403);
  const headers = { origin: ORIGIN };
  expect((await e.request.post("/api/salary", { data: { userId: "x", month: monthNow(), paid: true }, headers })).status()).toBe(403);
  expect((await e.request.post("/api/attendance/correct", { data: { userId: "x", day: "2026-01-01", status: "PRESENT", reason: "self service" }, headers })).status()).toBe(403);
  expect((await e.request.post("/api/attendance/anything", { data: { decision: "APPROVE" }, headers })).status()).toBe(403);
  // cross-origin writes are refused for everyone
  expect((await e.request.post("/api/attendance", { data: { status: "PRESENT" }, headers: { origin: "http://evil.example" } })).status()).toBe(403);
  await e.close();
});

test("the admin ticks salary paid, the employee is told and sees Paid; unticking needs a reason", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const p = await a.newPage();
  await p.goto("/dashboard/salary");
  await expect(p.getByRole("heading", { name: "Salary" })).toBeVisible();
  await expect(p.getByText(/No amounts|no salary amounts/i).first()).toBeVisible();
  const box = p.getByRole("checkbox", { name: `Salary paid for ${STAFF.name}` });
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(box).toBeChecked();
  await expect(p.getByText("1 of 1 paid").or(p.getByText(/\d+ of \d+ paid/)).first()).toBeVisible();

  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal?tab=salary");
  await expect(page.getByRole("heading", { name: "My salary" })).toBeVisible();
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
  await page.goto("/portal"); // notifications live on the Overview tab
  await expect(page.getByText(/Your salary for .* has been paid/).first()).toBeVisible();
  await expect(page.getByText(/PKR|Rs\.?\s?\d/)).toHaveCount(0); // no amounts anywhere

  // remove the tick: a reason is required, an empty prompt is refused
  p.once("dialog", (d) => void d.accept(""));
  await box.click(); // a plain click: the tick follows the server, so uncheck() would insist on an instant change
  await expect(p.getByRole("listitem").filter({ hasText: STAFF.name }).getByRole("alert")).toContainText(/why/i);
  await p.reload();
  await expect(p.getByRole("checkbox", { name: `Salary paid for ${STAFF.name}` })).toBeChecked();
  p.once("dialog", (d) => void d.accept("E2E ticked by mistake"));
  await p.getByRole("checkbox", { name: `Salary paid for ${STAFF.name}` }).click();
  await expect(p.getByRole("checkbox", { name: `Salary paid for ${STAFF.name}` })).not.toBeChecked();
  await page.goto("/portal?tab=salary");
  await expect(page.getByText("Not yet paid").first()).toBeVisible();
  await a.close();
  await e.close();
});

test("the employee portal fits a phone screen", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF, viewport: { width: 375, height: 812 } });
  const page = await e.newPage();
  await page.goto("/portal?tab=attendance");
  await expect(page.getByRole("heading", { name: "My attendance" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await e.close();
});
