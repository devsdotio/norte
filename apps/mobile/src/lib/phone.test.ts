import { describe, expect, it } from "vitest";

import {
  cleanPhoneInput,
  formatPhoneE164,
  friendlyOtpVerifyError,
  friendlyPhoneAuthError,
  phoneDigitsNeeded,
  phoneInputError,
  toE164Philippines,
} from "./phone";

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

describe("formatPhoneE164", () => {
  it("shows the whole number in groups", () => {
    expect(formatPhoneE164("+639171234567")).toBe("+63\u00a0917\u00a0123\u00a04567");
  });

  it("leaves anything else as it is", () => {
    expect(formatPhoneE164("+6391")).toBe("+6391");
  });
});

describe("phoneDigitsNeeded", () => {
  it.each([
    ["", 10],
    ["917", 10],
    ["0917123456", 11],
    ["63917", 12],
  ])("for %j is %i", (digits, needed) => {
    expect(phoneDigitsNeeded(digits)).toBe(needed);
  });
});

describe("cleanPhoneInput", () => {
  it.each([
    ["917 123-4567", "9171234567"],
    ["+63 917 123 4567", "639171234567"],
    ["91712345678", "9171234567"],
    ["091712345678", "09171234567"],
    ["9a1b7", "917"],
    ["abc", ""],
  ])("keeps the digits of %j, up to a full number", (text, digits) => {
    expect(cleanPhoneInput(text)).toBe(digits);
  });
});

describe("phoneInputError", () => {
  it.each(["", "0", "6", "63", "9", "09", "639", "917123"])("lets %j be typed on", (digits) => {
    expect(phoneInputError(digits)).toBeNull();
  });

  it.each(["8", "08", "638", "65", "8171234567"])("refuses the start of %j straight away", (digits) => {
    expect(phoneInputError(digits)).toMatch(/start with 9 or 09/);
  });

  it.each(["9171234567", "09171234567", "639171234567"])("accepts %s, as sending does", (digits) => {
    expect(phoneInputError(digits)).toBeNull();
    expect(toE164Philippines(digits)).toBe("+639171234567");
  });
});

describe("friendlyPhoneAuthError", () => {
  it("explains a disabled provider and passes other errors through", () => {
    expect(friendlyPhoneAuthError("phone_provider_disabled")).toContain("not enabled");
    expect(friendlyPhoneAuthError("Token has expired")).toBe("Token has expired");
  });
});

describe("friendlyPhoneAuthError (rate limits)", () => {
  it("asks the user to wait instead of showing the raw error", () => {
    expect(friendlyPhoneAuthError("over_sms_send_rate_limit")).toMatch(/wait a minute/i);
  });
});

describe("friendlyOtpVerifyError", () => {
  it("explains a wrong or expired code", () => {
    expect(friendlyOtpVerifyError("Token has expired or is invalid")).toMatch(/wrong or has expired/);
  });

  it("asks the user to wait when rate limited", () => {
    expect(friendlyOtpVerifyError("For security purposes, you can only request this after 60 seconds"))
      .toMatch(/wait a minute/i);
  });

  it("falls back to a connection message", () => {
    expect(friendlyOtpVerifyError("fetch failed")).toMatch(/connection/);
  });
});
