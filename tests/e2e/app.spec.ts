import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const axe = (page: Page) => new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

function countPlanRuns(page: Page) {
  const runs = { n: 0 };
  page.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/plan") && runs.n++);
  return runs;
}

const desk = (page: Page) => page.getByRole("list", { name: "What the agents did" });

// The birthday sample is the one where the check honestly sends work back: food money is below what a birthday party needs per guest.
test("runs a sample brief: the return with its numbers, the day run and the finished plan", async ({ page }) => {
  const errors = watchErrors(page);
  const runs = countPlanRuns(page);
  await page.goto("/plan?sample=birthday");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plan your event");
  await expect(page.getByLabel("Guests", { exact: true })).toHaveValue("25");
  expect((await axe(page)).violations).toEqual([]);

  // A double click starts one run, not two.
  await page.getByRole("button", { name: "Start the dry run" }).dblclick();
  await expect(page.getByRole("heading", { name: "Mastermind's board" })).toBeVisible({ timeout: 30_000 });
  await expect(desk(page)).toContainText("Sent the budget split back", { timeout: 30_000 });
  await expect(page.getByText("Food money per guest is too low").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Fixed after check 1/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Run the day" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/The day ran with no stops|Hold at \d\d:\d\d/).first()).toBeVisible({ timeout: 30_000 });
  await expect(desk(page)).toContainText("Final pass", { timeout: 30_000 });
  expect(runs.n).toBe(1);

  expect((await axe(page)).violations).toEqual([]);
  expect(errors).toEqual([]);
});

test("runs the day hour by hour and either stops on Hold with the fix or says what it checked", async ({ page }) => {
  await page.goto("/plan?sample=conference");
  await page.getByRole("button", { name: "Start the dry run" }).click();
  const verdict = page.getByText(/^(Hold at \d\d:\d\d|The day ran with no stops)$/).first();
  await expect(verdict).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("list", { name: "First run of the day" })).toBeVisible();
  if ((await verdict.innerText()).startsWith("Hold")) {
    await expect(page.getByRole("heading", { name: "Where the day breaks" })).toBeVisible();
    await expect(page.getByRole("list", { name: "First run of the day" })).toContainText("Breaks here.");
    await expect(page.getByRole("heading", { name: "How it was fixed" })).toBeVisible({ timeout: 30_000 });
  } else {
    await expect(page.getByRole("heading", { name: "What the run checked" })).toBeVisible();
  }
});

test("refuses a brief made of nonsense and says what to change at each field", async ({ page }) => {
  const runs = countPlanRuns(page);
  await page.goto("/plan?sample=birthday");
  await page.getByLabel("Date").fill("2020-01-05");
  await page.getByLabel("Budget", { exact: true }).fill("0");
  await page.getByLabel("Guests", { exact: true }).fill("6000");
  await page.getByRole("button", { name: "Start the dry run" }).click();
  await expect(page.getByText("This date has already passed")).toBeVisible();
  await expect(page.getByText("A budget of 0 cannot pay")).toBeVisible();
  await expect(page.getByText("up to 5,000 guests")).toBeVisible();
  await expect(page.getByLabel("Budget", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Budget", { exact: true })).toHaveValue("0");
  expect(runs.n).toBe(0);

  await page.getByLabel("Guests", { exact: true }).fill("");
  await page.getByRole("button", { name: "Start the dry run" }).click();
  await expect(page.getByText("Enter how many people are coming")).toBeVisible();
  expect(runs.n).toBe(0);
});

test("keeps the brief through a reload", async ({ page }) => {
  await page.goto("/plan");
  await page.getByLabel("Budget", { exact: true }).fill("12345");
  await page.reload();
  await expect(page.getByLabel("Budget", { exact: true })).toHaveValue("12345");
});

test("asks for a decision when the money cannot cover the guests, and re-plans with the answer", async ({ page }) => {
  await page.goto("/plan?sample=meetup");
  await page.getByRole("button", { name: "Start the dry run" }).click();
  await expect(page.getByText("Needs your decision", { exact: true }).first()).toBeVisible({ timeout: 45_000 });
  await expect(desk(page)).toContainText("Final pass", { timeout: 30_000 });
  await page.getByRole("button", { name: /^Invite \d+ guests/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("JS Night");
  await expect(desk(page)).toContainText("Final pass", { timeout: 45_000 });
});

test("says what happened when the planner cannot be reached and keeps the brief", async ({ page }) => {
  await page.route("**/api/plan", (route) => (route.request().method() === "POST" ? route.abort("failed") : route.continue()));
  await page.goto("/plan?sample=wedding");
  await page.getByRole("button", { name: "Start the dry run" }).click();
  await expect(page.getByText("Could not reach the planner")).toBeVisible();
  await expect(page.getByLabel("Guests", { exact: true })).toHaveValue("150");
});
