import { expect, test } from "@playwright/test";
import { ADMIN, ADMIN2, STAFF, STATE_FILE, STATE_FILE_STAFF, TINY_PNG } from "./constants";

test.describe.configure({ mode: "serial" });

test("the employee asks for the blue tick, is sent to WhatsApp, and the administrator approves it", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  // Never leave for WhatsApp in the test: capture the address instead.
  let whatsapp = "";
  await page.route("https://wa.me/**", async (r) => { whatsapp = r.request().url(); await r.fulfill({ status: 200, contentType: "text/html", body: "<p>WhatsApp (test)</p>" }); });
  await page.goto("/portal?tab=profile");
  await expect(page.getByTestId("profile-tab")).toBeVisible();
  await page.getByRole("button", { name: /Get verified · Rs 1,000/ }).click();
  await expect.poll(() => whatsapp).toContain("https://wa.me/923000000000");
  expect(decodeURIComponent(whatsapp)).toContain(STAFF.username);
  await page.waitForURL(/wa\.me/); // let the redirect finish before opening another page
  await page.goto("/portal?tab=profile");
  await expect(page.getByText(/request is with the administrator/)).toBeVisible();

  const a = await browser.newContext({ storageState: STATE_FILE });
  const ap = await a.newPage();
  await ap.goto("/dashboard/approvals");
  const row = ap.getByTestId("tick-requests").getByRole("listitem").filter({ hasText: STAFF.name });
  await expect(row).toBeVisible();
  ap.once("dialog", (d) => void d.accept());
  await row.getByRole("button", { name: "Approve tick" }).click();
  await expect(ap.getByText("No blue tick requests are waiting.")).toBeVisible();
  await a.close();

  await page.goto("/portal");
  await expect(page.getByRole("heading", { level: 1 }).getByRole("img", { name: "Verified" })).toBeVisible();
  await page.goto("/portal?tab=profile");
  await expect(page.getByText("You have the blue verified tick for life.")).toBeVisible();
  await e.close();
});

test("the employee edits their own profile from the Profile tab", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal?tab=profile");
  const phone = page.getByLabel("Phone number");
  await phone.fill("0300 1112223");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect.poll(async () => { await page.reload(); return page.getByLabel("Phone number").inputValue(); }).toBe("0300 1112223");
  await phone.fill("not <a> phone");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText(/Use digits, spaces/)).toBeVisible();
  await e.close();
});

test("employees and the administrator chat in one room, share a file, and the chat theme can be changed", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal?tab=chat");
  const chat = page.getByTestId("chat");
  await expect(chat).toBeVisible();
  const text = `Salam team ${Date.now()}`;
  await chat.getByLabel("Write a message").fill(text);
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByTestId("chat-message").filter({ hasText: text })).toBeVisible();
  await chat.getByTestId("chat-file").setInputFiles({ name: "site-photo.png", mimeType: "image/png", buffer: TINY_PNG });
  await expect(chat.getByTestId("chat-file-chip")).toContainText("site-photo.png");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByRole("img", { name: "site-photo.png" })).toBeVisible();

  await chat.getByLabel("Chat theme").selectOption("midnight");
  await expect(chat).toHaveAttribute("data-chat-theme", "midnight");
  await page.reload();
  await expect(page.getByTestId("chat")).toHaveAttribute("data-chat-theme", "midnight");

  const a = await browser.newContext({ storageState: STATE_FILE });
  const ap = await a.newPage();
  await ap.goto("/dashboard/chat");
  const msg = ap.getByTestId("chat-message").filter({ hasText: text });
  await expect(msg).toBeVisible();
  await expect(msg).toContainText(STAFF.name);
  ap.once("dialog", (d) => void d.accept());
  await msg.getByRole("button", { name: /Delete message/ }).click();
  await expect(ap.getByTestId("chat-message").filter({ hasText: text })).toHaveCount(0);
  await a.close();

  // Signed-out people cannot read the room or its files.
  const anon = await browser.newContext();
  const res = await anon.request.get("/api/chat");
  expect(res.status()).toBeGreaterThanOrEqual(400);
  await anon.close();
  await e.close();
});

test("an employee reports a problem from the bottom of the page and the administrator answers it in Changes", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal?tab=attendance");
  const box = page.getByTestId("report-box");
  await expect(box).toBeVisible();
  const words = `The salary tab shows the wrong month ${Date.now()}`;
  await box.getByLabel("Your message").fill(words);
  await box.getByRole("button", { name: "Send report" }).click();
  await expect(box.getByText(/sent to the administrator/)).toBeVisible();
  await expect(box.getByTestId("my-reports")).toContainText(words);

  const a = await browser.newContext({ storageState: STATE_FILE });
  const ap = await a.newPage();
  await ap.goto("/dashboard/changes");
  const item = ap.getByTestId("report-list").getByRole("listitem").filter({ hasText: words });
  await expect(item).toContainText("/portal");
  await item.getByLabel("Status").selectOption("DONE");
  await item.getByLabel(/Reply to the employee/).fill("Fixed, thank you");
  await item.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => { await ap.goto("/dashboard/changes?status=DONE"); return ap.getByTestId("report-list").getByText(words).count(); }).toBe(1);
  await a.close();

  await page.goto("/portal?tab=attendance");
  const mine = page.getByTestId("my-reports").getByRole("listitem").filter({ hasText: words });
  await expect(mine).toContainText("Done");
  await expect(mine).toContainText("Administrator: Fixed, thank you");
  await e.close();
});

test("an employee talks privately to the administrators; the admin answers from the conversation list", async ({ browser }) => {
  const e = await browser.newContext({ storageState: STATE_FILE_STAFF });
  const page = await e.newPage();
  await page.goto("/portal?tab=chat");
  await page.getByRole("navigation", { name: "Chat rooms" }).getByRole("link", { name: "Talk to admin" }).click();
  await expect(page).toHaveURL(/room=admin/);
  const chat = page.getByTestId("chat");
  await expect(chat.getByRole("heading", { name: "Talk to the administrator" })).toBeVisible();
  const ask = `Sir, salary slip chahiye ${Date.now()}`;
  await chat.getByLabel("Write a message").fill(ask);
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByTestId("chat-message").filter({ hasText: ask })).toBeVisible();

  const a = await browser.newContext({ storageState: STATE_FILE });
  const ap = await a.newPage();
  await ap.goto("/dashboard/chat");
  await expect(ap.getByTestId("chat").getByTestId("chat-message").filter({ hasText: ask })).toHaveCount(0); // not in the team room
  await ap.getByTestId("chat-people").getByRole("link", { name: new RegExp(STAFF.name) }).click();
  const adminChat = ap.getByTestId("chat");
  await expect(adminChat.getByRole("heading", { name: `Private: ${STAFF.name}` })).toBeVisible();
  await expect(adminChat.getByTestId("chat-message").filter({ hasText: ask })).toBeVisible();
  const answer = `Ji, bhej deta hoon ${Date.now()}`;
  await adminChat.getByLabel("Write a message").fill(answer);
  await adminChat.getByRole("button", { name: "Send" }).click();
  await expect(adminChat.getByTestId("chat-message").filter({ hasText: answer })).toBeVisible();
  await a.close();

  await expect(chat.getByTestId("chat-message").filter({ hasText: answer })).toBeVisible({ timeout: 15_000 }); // arrives by the 5 s refresh
  // Another employee's conversation cannot be opened by an employee.
  const res = await page.request.get(`/api/chat?with=${"x".repeat(20)}`);
  expect(res.status()).toBeGreaterThanOrEqual(400);
  await e.close();
});

test("the administrator edits their own name, and the new text-colour themes apply", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const page = await a.newPage();
  await page.goto("/account/security");
  await expect(page.getByRole("heading", { name: "My profile & security" })).toBeVisible();
  const name = page.getByLabel("Full name");
  const before = await name.inputValue();
  await name.fill(`${before} QA`);
  await page.getByRole("button", { name: "Save details" }).click();
  await expect.poll(async () => { await page.reload(); return page.getByLabel("Full name").inputValue(); }).toBe(`${before} QA`);
  await page.getByLabel("Full name").fill(before);
  await page.getByRole("button", { name: "Save details" }).click();
  await expect.poll(async () => { await page.reload(); return page.getByLabel("Full name").inputValue(); }).toBe(before);

  await page.goto("/dashboard");
  for (const [theme, ink] of [["royal", "rgb(42, 31, 61)"], ["sunset", "rgb(58, 36, 24)"], ["rose", "rgb(59, 26, 40)"], ["midnight", "rgb(227, 233, 245)"]] as const) {
    await page.getByLabel("Theme").first().selectOption(theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).color)).toBe(ink);
  }
  await page.getByLabel("Theme").first().selectOption("light");
  await a.close();
});

test("the company logo reveal plays once when the app is opened, can be skipped, and does not come back", async ({ browser }) => {
  const ctx = await browser.newContext();
  // Playwright marks itself as an automated browser (which skips the splash); pretend to be a person.
  await ctx.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  const splash = page.getByTestId("startup-splash");
  await expect(splash).toBeVisible();
  await expect(splash).toContainText("Al-Hameed Construction");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(splash).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(800);
  await expect(page.getByTestId("startup-splash")).toHaveCount(0); // once per browser session
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});

test("the splash ends by itself and Escape also closes it", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  const page = await ctx.newPage();
  await page.goto("/login");
  await expect(page.getByTestId("startup-splash")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("startup-splash")).toHaveCount(0);
  const p2 = await ctx.newPage(); // a new tab is a new session: it plays again, then finishes on its own
  await p2.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await p2.goto("/login");
  await expect(p2.getByTestId("startup-splash")).toBeVisible();
  await expect(p2.getByTestId("startup-splash")).toHaveCount(0, { timeout: 9000 });
  await ctx.close();
});

test("every administrator's name carries the blue tick (sidebar, profile page, users list)", async ({ browser }) => {
  const a = await browser.newContext({ storageState: STATE_FILE });
  const ap = await a.newPage();
  await ap.goto("/dashboard");
  await expect(ap.locator("aside, nav").getByRole("img", { name: "Verified" }).first()).toBeVisible();
  await ap.goto("/account/security");
  await expect(ap.getByTestId("profile-name").getByRole("img", { name: "Verified" })).toBeVisible();
  await ap.goto("/dashboard/users");
  const rowOf = (username: string) => ap.getByRole("row").filter({ has: ap.getByRole("cell", { name: username, exact: true }) });
  await expect(rowOf(ADMIN.username).getByRole("img", { name: "Verified" })).toHaveCount(1);
  await expect(rowOf(ADMIN2.username).getByRole("img", { name: "Verified" })).toHaveCount(1); // the second administrator too
  await a.close(); // (an ordinary employee without a purchase has no tick: covered by the unit test)
});
