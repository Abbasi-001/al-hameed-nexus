import { expect, test } from "@playwright/test";
import { STAFF, STATE_FILE, STATE_FILE_STAFF } from "./constants";

test.describe.configure({ mode: "serial" });

// Runs after 10-attendance-salary, which leaves the employee with a recorded day and a paid month.

test("the employee portal keeps Attendance and Salary in their own tabs, off the main page, each with a circle chart", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();

  await page.goto("/portal");
  const tabs = page.getByRole("navigation", { name: "Portal sections" });
  await expect(tabs).toBeVisible();
  await expect(page.getByRole("heading", { name: "My tasks", exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "My attendance" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "My salary" })).toHaveCount(0);

  await tabs.getByRole("link", { name: "Attendance" }).click();
  await expect(page).toHaveURL(/tab=attendance/);
  await expect(page.getByRole("heading", { name: "My attendance" })).toBeVisible();
  await expect(page.getByTestId("donut")).toBeVisible();
  await expect(page.getByRole("img", { name: /My attendance, last 60 days: Present \d+/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "My tasks", exact: false })).toHaveCount(0);

  await tabs.getByRole("link", { name: "Salary" }).click();
  await expect(page).toHaveURL(/tab=salary/);
  await expect(page.getByRole("heading", { name: "My salary" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Salary paid, last \d+ months: Paid \d+/ })).toBeVisible();

  await tabs.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("heading", { name: "My tasks", exact: false })).toBeVisible();
  await e.close();
});

test("the admin attendance and salary pages show circle charts", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard/attendance");
  await expect(page.getByTestId("donut")).toBeVisible();
  await expect(page.getByRole("img", { name: /all employees: Present \d+/ })).toBeVisible();
  await page.goto("/dashboard/salary");
  await expect(page.getByRole("img", { name: /all employees: Paid \d+/ })).toBeVisible();
  await a.close();
});

test("the theme picker changes the whole app, is remembered after a reload, and works on the login page too", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/dashboard");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "light");
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor || getComputedStyle(document.documentElement).backgroundColor);

  await page.getByLabel("Theme").first().selectOption("dark");
  await expect(html).toHaveAttribute("data-theme", "dark");
  const darkBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(darkBg).not.toBe(lightBg);

  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark"); // remembered through the cookie, no flash
  await page.goto("/dashboard/attendance");
  await expect(html).toHaveAttribute("data-theme", "dark");

  await page.getByLabel("Theme").first().selectOption("ocean");
  await expect(html).toHaveAttribute("data-theme", "ocean");
  await page.getByLabel("Theme").first().selectOption("light");
  await expect(html).toHaveAttribute("data-theme", "light");
  await a.close();

  const anon = await browser.newContext();
  const login = await anon.newPage();
  await login.goto("/login");
  await login.getByLabel("Theme").selectOption("forest");
  await expect(login.locator("html")).toHaveAttribute("data-theme", "forest");
  await anon.close();
});

test("a user can add, see and remove a profile picture; it is private to them", async ({ browser }) => {
  // 1x1 transparent PNG
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/account/security");
  await expect(page.getByRole("heading", { name: "Profile picture" })).toBeVisible();
  await page.getByTestId("avatar-input").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("status")).toContainText("Picture saved");
  const mine = await page.request.get("/api/account/avatar");
  expect(mine.status()).toBe(200);
  expect(mine.headers()["content-type"]).toBe("image/png");

  await page.goto("/portal");
  await expect(page.locator('img[src^="/api/account/avatar"]').first()).toBeVisible();

  // wrong type is refused on the server too, not just in the browser
  const bad = await page.request.post("/api/account/avatar", { multipart: { avatar: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("not an image at all") } }, headers: { origin: new URL(page.url()).origin } });
  expect(bad.status()).toBe(400);

  // the administrator never receives the employee's picture from this address
  const a = await browser.newContext({ storageState: STATE_FILE });
  const admin = await a.newPage();
  expect((await admin.request.get("/api/account/avatar")).status()).toBe(404);
  await a.close();
  const anon = await browser.newContext();
  expect((await anon.request.get("/api/account/avatar")).status()).toBe(401);
  await anon.close();

  await page.goto("/account/security");
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("status")).toContainText("Picture removed");
  expect((await page.request.get("/api/account/avatar")).status()).toBe(404);
  await e.close();
});

test("the administrator picks the Employee of the Month, every employee sees it, and the progress line graph shows the team", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const admin = await a.newPage();
  await admin.goto("/dashboard/progress");
  await expect(admin.getByRole("heading", { name: "Team progress & recognition" })).toBeVisible();

  // line graph: one line per employee, the numbers are also in a table, and the metric can be switched
  const chart = admin.getByTestId("line-chart");
  await expect(chart).toBeVisible();
  await expect(chart.getByRole("img", { name: /Tasks completed/ })).toBeVisible();
  await expect(chart.locator("polyline").first()).toBeAttached(); // a flat zero line has no height, so it is attached rather than "visible"
  await admin.getByLabel("Show", { exact: true }).selectOption("present");
  await admin.getByRole("button", { name: "Show", exact: true }).click();
  await expect(admin.getByRole("heading", { name: /Days present, last 6 months/ })).toBeVisible();
  await chart.getByText("Show the numbers").click();
  await expect(chart.getByRole("row", { name: new RegExp(STAFF.name) })).toBeVisible();

  // nobody chosen yet
  await expect(admin.getByText("No Employee of the Month chosen yet")).toBeVisible();
  const form = admin.locator("form").filter({ has: admin.getByRole("button", { name: "Save Employee of the Month" }) });
  const winnerValue = await form.locator("select[name=userId] option", { hasText: STAFF.name }).first().getAttribute("value");
  await form.locator("select[name=userId]").selectOption(winnerValue!);
  await form.locator("textarea[name=note]").fill("Never missed a day this month");
  await form.getByRole("button", { name: "Save Employee of the Month" }).click();
  await expect(admin.getByTestId("employee-of-month")).toContainText(STAFF.name);
  await expect(admin.getByTestId("past-winners")).toContainText(STAFF.name);

  // the employee sees the banner on the portal Overview and was notified; the page is not on the Attendance tab
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal");
  const banner = page.getByTestId("employee-of-month");
  await expect(banner).toContainText("Employee of the Month");
  await expect(banner).toContainText(STAFF.name);
  await expect(banner).toContainText("Never missed a day this month");
  await expect(page.getByText(/You are Employee of the Month/).first()).toBeVisible();

  // employees cannot reach the admin page or choose anyone
  await page.goto("/dashboard/progress");
  await expect(page).toHaveURL(/\/portal/);
  const post = await page.request.post("/api/recognition", { data: { userId: "x", month: "2026-01" }, headers: { origin: new URL(page.url()).origin } });
  expect([401, 403]).toContain(post.status());

  await e.close();
  await a.close();
});
