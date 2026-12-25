import { describe, expect, it } from "vitest";

import { scrubBreadcrumb, scrubEvent, scrubText, scrubUrl } from "./crash-scrub";

describe("crash report scrubbing (ADR-058)", () => {
  it("removes Philippine mobile numbers in every common form", () => {
    for (const phone of ["09171234567", "+639171234567", "639171234567", "0917 123 4567", "+63 917-123-4567"]) {
      expect(scrubText(`OTP failed for ${phone}`)).toBe("OTP failed for [redacted]");
    }
  });

  it("removes coordinates, emails and tokens but keeps ordinary numbers", () => {
    expect(scrubText("rider at 11.0513, 124.0099")).toBe("rider at [redacted], [redacted]");
    expect(scrubText("mail juan@example.com")).toBe("mail [redacted]");
    expect(scrubText("Bearer abc.def-ghi")).toBe("[redacted]");
    expect(scrubText("jwt eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4f")).toBe("jwt [redacted]");
    expect(scrubText("fare 120.50 for 3 items, retry 2")).toBe("fare 120.50 for 3 items, retry 2");
  });

  it("drops query strings from URLs, where Supabase filters carry values", () => {
    expect(scrubUrl("https://x.supabase.co/rest/v1/profiles?phone=eq.639171234567&select=*")).toBe(
      "https://x.supabase.co/rest/v1/profiles",
    );
    expect(scrubUrl("https://x.supabase.co/rest/v1/rpc/rider_update_location")).toBe(
      "https://x.supabase.co/rest/v1/rpc/rider_update_location",
    );
  });

  it("strips the user, request body and headers, and scrubs the error text", () => {
    const out = scrubEvent({
      user: { id: "u1", ip_address: "1.2.3.4" },
      message: "save failed for 09171234567",
      request: { url: "https://x.co/a?b=1", data: "{phone}", headers: { Authorization: "x" } },
      exception: { values: [{ value: "near 11.05131,124.00991" }] },
    });
    expect(out.user).toBeUndefined();
    expect(out.message).toBe("save failed for [redacted]");
    expect(out.request).toEqual({ url: "https://x.co/a" });
    expect(out.exception?.values?.[0]?.value).toBe("near [redacted],[redacted]");
  });

  it("replaces personal fields in breadcrumb data and scrubs nested strings", () => {
    const crumb = scrubBreadcrumb({
      message: "console: 09171234567",
      data: { url: "https://x.co/p?id=1", phone: "0917", nested: { lat: 11.05, note: "call +639171234567" }, status_code: 400 },
    });
    expect(crumb.message).toBe("console: [redacted]");
    expect(crumb.data).toEqual({
      url: "https://x.co/p",
      phone: "[redacted]",
      nested: { lat: "[redacted]", note: "call [redacted]" },
      status_code: 400,
    });
  });

  it("keeps device and app context, which a crash needs, untouched", () => {
    const device = { model: "SM-A145F", battery_level: 54.123456 };
    const out = scrubEvent({ contexts: { device, custom: { where: "11.051312" } } });
    expect(out.contexts?.device).toBe(device);
    expect(out.contexts?.custom).toEqual({ where: "[redacted]" });
  });
});
