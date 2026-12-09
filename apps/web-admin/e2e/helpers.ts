// Shared by the web-admin specs and the sign-in setup.
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, type Locator, type Page } from "@playwright/test";

export type Seed = {
  adminEmail: string;
  adminPassword: string;
  pendingRiderIdNumber: string;
  deliveredCustomerName: string;
  toSettleCustomerNames: string[];
};

/** Signed-in admin session, written by auth.setup.ts. Git-ignored and never uploaded by CI. */
export const ADMIN_STATE = path.resolve(__dirname, ".auth/admin.json");

let cached: Seed | undefined;
/** scripts/e2e/.seed.json, written by scripts/e2e/seed-devices.mjs. */
export function seed(): Seed {
  cached ??= JSON.parse(readFileSync(path.resolve(__dirname, "../../../scripts/e2e/.seed.json"), "utf8")) as Seed;
  return cached;
}

/**
 * Sets an input's value in the page. Unlike fill(), the value is not part of the step title in
 * the report, and the callers also turn tracing off. The login inputs are uncontrolled (the server
 * action reads FormData), so a plain value assignment is enough.
 */
async function setValue(input: Locator, value: string) {
  await input.evaluate((el, v) => {
    (el as HTMLInputElement).value = v;
  }, value);
}

/** Email + password sign-in (app/login/login-form.tsx). Callers run it with tracing off. */
export async function signIn(page: Page) {
  const s = seed();
  await page.goto("/login");
  await setValue(page.getByLabel("Email", { exact: true }), s.adminEmail);
  await setValue(page.getByLabel("Password", { exact: true }), s.adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // components/admin/sidebar.tsx
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible({ timeout: 120_000 });
}
