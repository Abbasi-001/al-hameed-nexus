import { expect, test } from "@playwright/test";
import { ADMIN, SETUP_KEY, STATE_FILE } from "./constants";

test.describe.configure({ mode: "serial" });

test("a fresh install sends every visitor to the one-time setup screen", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/(setup|login)/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup/);
  await expect(page.getByRole("heading", { name: "Initial Setup" })).toBeVisible();
});

test("setup refuses a wrong setup key, then creates the Super Admin and signs in", async ({ page }) => {
  await page.goto("/setup");
  const fill = async (key: string) => {
    await page.getByLabel("Setup key").fill(key);
    await page.getByLabel("Full name").fill(ADMIN.name);
    await page.getByLabel("Username").fill(ADMIN.username);
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.locator('input[name="password"]').fill(ADMIN.password);
    await page.locator('input[name="confirmPassword"]').fill(ADMIN.password);
    await page.getByRole("button", { name: /Create administrator/ }).click();
  };
  await fill("wrong-key");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/setup/);
  await fill(SETUP_KEY);
  await page.waitForURL(/\/dashboard|\/onboarding/);
  await page.context().storageState({ path: STATE_FILE });
});

test("setup is closed for good afterwards", async ({ page }) => {
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/login/);
  const res = await page.request.post("/api/setup", { data: { setupKey: SETUP_KEY, name: "Intruder", username: "intruder", email: "i@example.test", password: "Another-Passw0rd!x", confirmPassword: "Another-Passw0rd!x" }, headers: { origin: "http://127.0.0.1:3200" } });
  expect(res.status()).toBe(409);
});

test("sign-in rejects a wrong password, accepts the right one, and protected pages need a session", async ({ page, browser }) => {
  await page.goto("/login");
  await page.getByLabel("Username or email").fill(ADMIN.username);
  await page.getByLabel("Password").fill("Wrong-Password-1!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.context().storageState({ path: STATE_FILE }); // a fresh session for the other spec files
  const anon = await browser.newContext();
  const p2 = await anon.newPage();
  await p2.goto("http://127.0.0.1:3200/dashboard/finance");
  await expect(p2).toHaveURL(/\/login/);
  expect((await anon.request.get("http://127.0.0.1:3200/api/reports/pnl?format=csv")).status()).toBe(401);
  await anon.close();
});

test("sign-out ends the session", async ({ browser }) => {
  const ctx = await browser.newContext(); // its own session, so the shared one stays valid
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:3200/login");
  await page.getByLabel("Username or email").fill(ADMIN.username);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("http://127.0.0.1:3200/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await ctx.close();
});