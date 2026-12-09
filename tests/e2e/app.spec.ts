import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("plans a sample event, shows the review loop and passes an accessibility scan", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const before = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(before.violations).toEqual([]);

  await page.getByRole("button", { name: /Garden wedding/ }).click();
  await page.getByRole("button", { name: "Plan this event" }).click();

  const log = page.getByRole("log");
  await expect(log).toContainText("Sent the budget split back", { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Run of show", level: 3 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("table")).toContainText("Total");
  await expect(page.getByText(/Plan health after 2 review rounds/)).toBeVisible();

  const after = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(after.violations).toEqual([]);

  await page.getByRole("button", { name: "15 more guests" }).click();
  await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible({ timeout: 30_000 });
  // No CSP violations, hydration errors or runtime errors along the way.
  expect(errors).toEqual([]);
});

test("offers a decision when the money cannot cover the guests", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Meetup on a shoestring/ }).click();
  await page.getByRole("button", { name: "Plan this event" }).click();
  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Invite \d+ guests/ }).click();
  await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible({ timeout: 30_000 });
});
