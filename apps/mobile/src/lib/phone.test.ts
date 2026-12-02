import { describe, expect, it } from "vitest";

import { friendlyPhoneAuthError, maskPhoneE164, toE164Philippines } from "./phone";

describe("toE164Philippines", () => {
  it.each([
    ["09171234567"],
    ["0917 123 4567"],
    ["0917-123-4567"],
    ["9171234567"],
    ["639171234567"],
    ["+63 917 123 4567"],
  ])("normalizes %s", (input) => {
    expect(toE164Philippines(input)).toBe("+639171234567");
  });

  it.each([[""], ["abc"], ["0917123456"], ["091712345678"], ["8171234567"]])(
    "refuses %j",
    (input) => {
      expect(toE164Philippines(input)).toBeNull();
    },
  );
});

describe("maskPhoneE164", () => {
  it("hides the middle digits", () => {
    const masked = maskPhoneE164("+639171234567");
    expect(masked).not.toContain("1712345");
    expect(masked.endsWith("67")).toBe(true);
  });
});

describe("friendlyPhoneAuthError", () => {
  it("explains a disabled provider and passes other errors through", () => {
    expect(friendlyPhoneAuthError("phone_provider_disabled")).toContain("not enabled");
    expect(friendlyPhoneAuthError("Token has expired")).toBe("Token has expired");
  });
});
