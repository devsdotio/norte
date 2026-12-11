// Signs the seeded admin in once and saves the session for the specs (project "setup" in
// playwright.config.ts, tracing and screenshots off so the password is never recorded). Then opens
// every page the specs use, so `next dev` compiles them here and not inside a test's first assertion.
import { expect, test as setup } from "@playwright/test";

import { ADMIN_STATE, signIn } from "./helpers";

const PAGES = ["/", "/kyc", "/customers", "/errands", "/settings"];

setup("sign in and warm up the admin pages", async ({ page }) => {
  setup.setTimeout(600_000);
  await signIn(page);
  await page.context().storageState({ path: ADMIN_STATE });

  for (const route of PAGES) {
    await page.goto(route, { timeout: 180_000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 180_000 });
  }
});
