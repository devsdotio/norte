// web-admin against a local stack seeded by scripts/e2e/seed-devices.mjs (see playwright.config.ts).
// Runs in file order on one worker: later tests don't depend on earlier ones, except that each one
// changes the seeded state it checks.
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

type Seed = {
  adminEmail: string;
  adminPassword: string;
  pendingRiderIdNumber: string;
  deliveredCustomerName: string;
  toSettleCustomerName: string;
};

let cached: Seed | undefined;
function seed(): Seed {
  cached ??= JSON.parse(readFileSync(path.resolve(__dirname, "../../../scripts/e2e/.seed.json"), "utf8")) as Seed;
  return cached;
}

/** Email + password sign-in (app/login/login-form.tsx), then the page at `to`. */
async function signIn(page: Page, to = "/") {
  const s = seed();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(s.adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(s.adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  if (to !== "/") await page.goto(to);
}

test("admin signs in", async ({ page }) => {
  await signIn(page);
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
});

test("KYC queue shows the pending rider and approves a document", async ({ page }) => {
  await signIn(page, "/kyc");
  await expect(page.getByRole("heading", { level: 1, name: "KYC queue" })).toBeVisible();

  // One card per rider (components/kyc/kyc-queue-table.tsx); the seeded rider's ID number is on it.
  const card = page
    .getByRole("list", { name: "Riders awaiting review" })
    .getByRole("listitem")
    .filter({ hasText: seed().pendingRiderIdNumber });
  await expect(card).toHaveCount(1);
  await expect(card.getByText("pending", { exact: true })).toBeVisible();

  // The first photo still waiting (a retry finds the next one). Tile buttons: "Approve <label>".
  const approve = card.getByRole("button", { name: /^Approve (?!rider$)/ }).first();
  const label = ((await approve.getAttribute("aria-label")) ?? "").replace(/^Approve /, "");
  expect(label).not.toBe("");
  await approve.click();

  await expect(card.getByRole("button", { name: `Open ${label} (approved)`, exact: true })).toBeVisible();
  // Saved, not only optimistic: still approved after a reload.
  await page.reload();
  await expect(card.getByRole("button", { name: `Open ${label} (approved)`, exact: true })).toBeVisible();
});

test("Customers: suspend with a reason, then reinstate", async ({ page }) => {
  await signIn(page, "/customers");
  const row = page
    .getByRole("region", { name: "Customers", exact: true })
    .getByRole("row")
    .filter({ hasText: seed().deliveredCustomerName });
  await expect(row).toHaveCount(1);
  // Status badge (components/customers/customers-table.tsx), from the server, not the optimistic state.
  const status = row.getByRole("cell").nth(2);
  await expect(status).toHaveText("Active");

  await row.getByRole("button", { name: "Suspend", exact: true }).click();
  await row.getByLabel("Reason for suspending this customer").fill("E2E: repeated fake orders reported by riders");
  await row.getByRole("button", { name: "Suspend customer" }).click();
  await expect(status).toHaveText("Suspended");
  await page.reload();
  await expect(status).toHaveText("Suspended");

  await row.getByRole("button", { name: "Reinstate" }).click();
  await expect(status).toHaveText("Active");
  await page.reload();
  await expect(status).toHaveText("Active");
});

test("Errands: resolve the to-settle case with customer at fault", async ({ page }) => {
  await signIn(page, "/errands");
  const cases = page.getByRole("region", { name: "Cancelled errands to settle" });
  const row = cases.getByRole("row").filter({ hasText: seed().toSettleCustomerName });
  await expect(row).toHaveCount(1);

  // components/errands/cancel-case-resolve-control.tsx
  await row.getByRole("button", { name: "Settle" }).click();
  await row.getByLabel("What happened to the goods?").selectOption("rider_kept_goods");
  // The Yes/No radios are visually hidden inside their labels; click the label.
  await row.locator("fieldset").getByText("Yes", { exact: true }).click();
  await expect(row.getByRole("radio", { name: "Yes" })).toBeChecked();
  await row.getByLabel("Note (optional)").fill("E2E: customer did not answer at the door");
  await row.getByRole("button", { name: "Save", exact: true }).click();

  // The case leaves the open list (the card disappears when it was the last one). `row` re-resolves
  // inside the cases region, so the cancelled errand in the recent-errands table below doesn't count.
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Errands" })).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("Settings: save new-customer trust numbers", async ({ page }) => {
  await signIn(page, "/settings");
  // components/settings/customer-trust-form.tsx; the page has a second form with its own Save.
  const cap = page.getByLabel("Cash-on-delivery item limit (₱)");
  const until = page.getByLabel("Until this many delivered errands");
  const pins = page.getByLabel("Wrong-pin reports before review");
  const form = page.locator("form").filter({ has: cap });

  const before = { cap: await cap.inputValue(), until: await until.inputValue(), pins: await pins.inputValue() };
  // Values that differ from whatever is stored now.
  const next = {
    cap: before.cap === "425" ? "430" : "425",
    until: before.until === "4" ? "5" : "4",
    pins: before.pins === "6" ? "7" : "6",
  };

  await cap.fill(next.cap);
  await until.fill(next.until);
  await pins.fill(next.pins);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved.");

  await page.reload();
  await expect(cap).toHaveValue(next.cap);
  await expect(until).toHaveValue(next.until);
  await expect(pins).toHaveValue(next.pins);

  // Put the seeded values back so a rerun on the same stack starts from them.
  await cap.fill(before.cap);
  await until.fill(before.until);
  await pins.fill(before.pins);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved.");
});
