// web-admin against a local stack seeded by scripts/e2e/seed-devices.mjs (see playwright.config.ts).
// The specs reuse the session auth.setup.ts saved (the sign-in itself is signin.spec.ts). They run
// in file order on one worker, and each is safe to retry once (playwright.config.ts `retries: 1`).
import { expect, test } from "@playwright/test";

import { seed } from "./helpers";

test("KYC queue shows the pending rider and approves a document", async ({ page }) => {
  await page.goto("/kyc");
  await expect(page.getByRole("heading", { level: 1, name: "KYC queue" })).toBeVisible();

  // One row per rider (components/kyc/kyc-queue-table.tsx); the seeded rider's ID number is on it.
  const row = page
    .getByRole("region", { name: "Riders awaiting review" })
    .getByRole("row")
    .filter({ hasText: seed().pendingRiderIdNumber });
  await expect(row).toHaveCount(1);
  await expect(row.getByText("pending", { exact: true })).toBeVisible();

  // Review opens the rider's sheet, where the photos are.
  await row.getByRole("button", { name: /^Review / }).click();
  const sheet = page.getByRole("dialog");
  // The first photo still waiting (a retry finds the next one). Tile buttons: "Approve <label>".
  const approve = sheet.getByRole("button", { name: /^Approve (?!rider$)/ }).first();
  const label = ((await approve.getAttribute("aria-label")) ?? "").replace(/^Approve /, "");
  expect(label).not.toBe("");
  await approve.click();

  await expect(sheet.getByRole("button", { name: `Open ${label} (approved)`, exact: true })).toBeVisible();
  // Saved, not only optimistic: still approved after a reload.
  await page.reload();
  await row.getByRole("button", { name: /^Review / }).click();
  await expect(sheet.getByRole("button", { name: `Open ${label} (approved)`, exact: true })).toBeVisible();
});

test("Customers: suspend with a reason, then reinstate", async ({ page }) => {
  await page.goto("/customers");
  const row = page
    .getByRole("region", { name: "Customers", exact: true })
    .getByRole("row")
    .filter({ hasText: seed().deliveredCustomerName });
  await expect(row).toHaveCount(1);
  // Status badge (components/customers/customers-table.tsx), from the server, not the optimistic state.
  const status = row.getByRole("cell").nth(2);
  await expect(status).toHaveText(/^(Active|Suspended)$/);

  const reinstate = async () => {
    await row.getByRole("button", { name: "Reinstate", exact: true }).click();
    await row.getByRole("button", { name: "Reinstate customer" }).click();
  };

  // A retry after a failure mid-test may find the customer still suspended: reinstate first.
  if ((await status.textContent())?.trim() === "Suspended") {
    await reinstate();
    await expect(status).toHaveText("Active");
  }

  await row.getByRole("button", { name: "Suspend", exact: true }).click();
  await row.getByLabel("Reason for suspending this customer").fill("E2E: repeated fake orders reported by riders");
  await row.getByRole("button", { name: "Suspend customer" }).click();
  await expect(status).toHaveText("Suspended");
  await page.reload();
  await expect(status).toHaveText("Suspended");

  await reinstate();
  await expect(status).toHaveText("Active");
  await page.reload();
  await expect(status).toHaveText("Active");
});

test("Errands: receipts show their amount and open the photo", async ({ page }) => {
  await page.goto("/errands");
  const errands = page.getByRole("region", { name: "Errands", exact: true });
  // Both seeded to-settle errands have a ₱90 receipt (scripts/e2e/seed-devices.mjs).
  const link = errands.getByRole("link", { name: "Receipt ₱90.00" }).first();
  await expect(link).toBeVisible();
  const photo = await page.request.get((await link.getAttribute("href"))!);
  expect(photo.ok()).toBe(true);
});

test("Errands: resolve the to-settle case with customer at fault", async ({ page }) => {
  await page.goto("/errands?tab=to-settle");
  const cases = page.getByRole("region", { name: "Cancelled errands to settle" });
  // The seed opens two cases, so a retry still finds one; take the first one still open.
  const seeded = new RegExp(seed().toSettleCustomerNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
  const first = cases.getByRole("row").filter({ hasText: seeded }).first();
  await expect(first).toBeVisible();
  const name = (await first.getByRole("link").first().textContent())?.trim() ?? "";
  expect(seed().toSettleCustomerNames).toContain(name);
  const row = cases.getByRole("row").filter({ hasText: name });
  await expect(row).toHaveCount(1);

  // components/errands/cancel-case-resolve-control.tsx
  await row.getByRole("button", { name: "Settle" }).click();
  await row.getByLabel("What happened to the goods?").selectOption("rider_kept_goods");
  // The Yes/No radios are visually hidden inside their labels; click the label.
  await row.locator("fieldset").getByText("Yes", { exact: true }).click();
  await expect(row.getByRole("radio", { name: "Yes" })).toBeChecked();
  await row.getByLabel("Note (optional)").fill("E2E: customer did not answer at the door");
  await row.getByRole("button", { name: "Save", exact: true }).click();

  // The case leaves the open list (the table disappears when it was the last one).
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Errands" })).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("Settings: save new-customer trust numbers", async ({ page }) => {
  await page.goto("/settings");
  // components/settings/customer-trust-form.tsx: Edit opens the form in a dialog.
  const edit = () => page.getByRole("button", { name: "Edit new customer limits" }).click();
  const dialog = page.getByRole("dialog");
  const cap = dialog.getByLabel("Cash-on-delivery item limit (₱)");
  const until = dialog.getByLabel("Until this many delivered errands");
  const pins = dialog.getByLabel("Wrong-pin reports before review");
  const save = async () => {
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);
  };

  await edit();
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
  await save();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  await page.reload();
  await edit();
  await expect(cap).toHaveValue(next.cap);
  await expect(until).toHaveValue(next.until);
  await expect(pins).toHaveValue(next.pins);

  // Put the seeded values back so a rerun on the same stack starts from them.
  await cap.fill(before.cap);
  await until.fill(before.until);
  await pins.fill(before.pins);
  await save();
});

test("a page visited in the last minutes opens from memory; clicking the current page reads it again", async ({ page }) => {
  const reads: string[] = [];
  page.on("request", (r) => {
    // Page reads only: a prefetch asks for the loading state, not the data.
    if (r.headers()["rsc"] && !r.headers()["next-router-prefetch"]) reads.push(new URL(r.url()).pathname);
  });
  const nav = page.getByRole("navigation", { name: "Main" });
  const open = async (name: string) => {
    await nav.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  };

  await page.goto("/settings");
  await open("Customers");
  await open("Riders");
  expect(reads.filter((p) => p === "/customers")).toHaveLength(1);

  await open("Customers");
  await expect(page.getByRole("region", { name: "Customers", exact: true })).toBeVisible();
  expect(reads.filter((p) => p === "/customers")).toHaveLength(1);

  await open("Customers");
  await expect.poll(() => reads.filter((p) => p === "/customers").length).toBe(2);
});

test("Finance: add an expense once, then void it", async ({ page }) => {
  await page.goto("/finance");
  const tile = page.getByRole("list", { name: "Key numbers" }).getByRole("listitem").filter({ hasText: /^Expenses/ });
  const before = await tile.innerText();
  const payee = `E2E payee ${Date.now()}`;

  await page.getByRole("button", { name: "Add expense" }).click();
  await page.getByLabel("Amount (₱)").fill("123.45");
  await page.getByLabel("Category").selectOption("sms");
  await page.getByLabel("Paid to").fill(payee);
  await page.getByRole("button", { name: "Save expense" }).dblclick();
  const row = page.getByRole("row").filter({ hasText: payee });
  await expect(row).toHaveCount(1);
  await page.reload();
  await expect(row).toHaveCount(1);
  expect(await tile.innerText()).not.toBe(before);

  await row.getByRole("button", { name: "Void" }).click();
  await row.getByLabel("Reason for voiding this expense").fill("E2E: entered by mistake");
  await row.getByRole("button", { name: "Void expense" }).click();
  await expect(row.getByText("Voided", { exact: true })).toBeVisible();
  await expect.poll(() => tile.innerText()).toBe(before);
});
