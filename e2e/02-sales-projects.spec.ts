import { expect, test } from "@playwright/test";
import { STATE_FILE } from "./constants";

test.use({ storageState: STATE_FILE });
test.describe.configure({ mode: "serial" });

test("create a client, then a project for that client, and see the workspace tabs", async ({ page }) => {
  await page.goto("/dashboard/clients/new");
  await page.getByLabel("Full name").fill("E2E Client Ahmed");
  await page.getByLabel("Phone (WhatsApp)").fill("0300-1112223");
  await page.getByLabel("City").fill("Lahore");
  await page.getByRole("button", { name: "Create client" }).click();
  await page.waitForURL(/\/dashboard\/clients\/(?!new$)[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: /E2E Client Ahmed/ })).toBeVisible();

  await page.goto("/dashboard/projects/new");
  await page.getByLabel("Project name").fill("E2E Tower Block");
  await page.getByLabel("Client").selectOption({ label: /E2E Client Ahmed/ } as never).catch(async () => {
    const value = await page.locator("select[name=clientId] option", { hasText: "E2E Client Ahmed" }).getAttribute("value");
    await page.getByLabel("Client").selectOption(value!);
  });
  await page.getByLabel("Contract value (PKR)").fill("12500000");
  await page.getByLabel("Budget (PKR)").fill("9000000");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/dashboard\/projects\/(?!new$)[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: "E2E Tower Block" })).toBeVisible();
  await expect(page.getByText("PKR 12,500,000.00").first()).toBeVisible();

  const tabs = page.getByRole("navigation", { name: "Project sections" });
  for (const name of ["Overview", "Tasks", "Materials", "Labour", "Finance", "Files & photos", "Site activity"]) await expect(tabs.getByRole("link", { name })).toBeVisible();
  await tabs.getByRole("link", { name: "Materials" }).click();
  await expect(page.getByText("Nothing issued yet")).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Materials" })).toHaveAttribute("aria-current", "page");
});

test("a milestone can be added and approved, and progress follows", async ({ page }) => {
  await page.goto("/dashboard/projects");
  await page.getByRole("link", { name: /E2E Tower Block/ }).click();
  await page.locator('input[name="title"]').fill("Foundation");
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByText("Foundation")).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/Approved 20\d\d-/)).toBeVisible();
  await expect(page.getByText("100%").first()).toBeVisible();
});

test("Client Hunter checks a pasted list and imports only the new prospect as a lead", async ({ page }) => {
  await page.goto("/dashboard/client-hunter");
  await page.getByRole("button", { name: "Skip" }).click(); // first-visit tutorial (covered in its own test)
  const csv = "name,company,phone,city\nE2E Prospect,E2E Builders,0321-5550199,Multan\nE2E Client Ahmed,,0300-1112223,Lahore\nE2E Prospect Again,E2E Builders,+92 321 5550199,";
  await page.getByLabel(/Paste prospects/).fill(csv);
  await page.getByRole("button", { name: "Check list" }).click();
  await expect(page.getByText(/3 row\(s\):/)).toBeVisible();
  await expect(page.getByText("Already in NEXUS", { exact: true })).toBeVisible();
  await expect(page.getByText("phone +30, company +15, city +10").first()).toBeVisible(); // score comes with its reason
  await expect(page.getByText("Repeated in list", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Import 1 new lead/ }).click();
  await expect(page.getByText("1 lead(s) created.")).toBeVisible();

  await page.goto("/dashboard/leads?q=E2E Prospect");
  await expect(page.getByText("Client Hunter import")).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Prospect", exact: true })).toBeVisible();

  await page.goto("/dashboard/client-hunter");
  await page.getByLabel(/Paste prospects/).fill(csv);
  await page.getByRole("button", { name: "Check list" }).click();
  await expect(page.getByRole("button", { name: /Import \d+ new lead/ })).toHaveCount(0); // nothing new the second time
});

test("Client Hunter tutorial starts on the first visit, can be skipped, stays closed, and reopens from the button", async ({ page }) => {
  await page.goto("/dashboard/client-hunter");
  const tour = page.getByRole("dialog");
  await expect(tour.getByRole("heading", { name: "Welcome to Client Hunter" })).toBeVisible();
  await tour.getByRole("button", { name: "Next" }).click();
  await expect(tour.getByText("Step 2 of 8")).toBeVisible();
  await tour.getByRole("button", { name: "Back" }).click();
  await expect(tour.getByText("Step 1 of 8")).toBeVisible();
  await page.keyboard.press("Escape"); // same as Skip
  await expect(tour).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Client Hunter" })).toBeVisible();
  await expect(tour).toHaveCount(0); // not shown again after skipping

  await page.getByRole("button", { name: "Show tutorial" }).click();
  for (let n = 1; n < 8; n++) await tour.getByRole("button", { name: "Next" }).click();
  await expect(tour.getByText("Step 8 of 8")).toBeVisible();
  await expect(tour.getByRole("button", { name: "Skip" })).toHaveCount(0);
  await tour.getByRole("button", { name: "Finish tutorial" }).click();
  await expect(tour).toHaveCount(0);
});