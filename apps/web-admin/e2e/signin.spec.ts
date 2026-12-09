// A real sign-in from a blank session (the other specs reuse auth.setup.ts's session).
// Tracing and screenshots off for this file: it types the admin password. Playwright allows
// trace/screenshot in use() only at the top level of a file, so this test has its own file.
import { expect, test } from "@playwright/test";

import { signIn } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] }, trace: "off", screenshot: "off" });

test("admin signs in", async ({ page }) => {
  await signIn(page);
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
});
