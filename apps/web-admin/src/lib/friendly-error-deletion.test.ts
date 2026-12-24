import { describe, expect, it, vi } from "vitest";

import { friendlyAdminError } from "./friendly-error";

// F1.15 (20260106090000): the guards that stop ops reinstating a deleted account.
describe("friendlyAdminError — deleted accounts", () => {
  it("explains why a deleted customer or rider can't be reinstated", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const expected =
      "This person deleted their account, so it can't be reinstated. They can sign up again as a new account.";
    for (const raw of [
      "This account was deleted by its owner and cannot be reinstated.",
      "This rider deleted their account and cannot be reinstated.",
      "A deleted account cannot be restored.",
    ]) {
      expect(friendlyAdminError(new Error(raw), "fallback")).toBe(expected);
    }
  });
});
