import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  SUPPORT_FACEBOOK_URL_PATTERN,
  SUPPORT_PHONE_PATTERN,
  normalizeSupportPhone,
  supportActions,
  supportContactProblem,
} from "./support-contact";

const SQL = readFileSync(join(__dirname, "../../../../supabase/migrations/20251226090000_support_contact.sql"), "utf8");

describe("supportActions", () => {
  it("turns a phone into one Call action with the +63 number", () => {
    expect(supportActions({ phone: "09171234567", facebookUrl: null })).toEqual([
      { kind: "call", label: "Call Norte", url: "tel:+639171234567" },
    ]);
  });

  it("gives both actions, phone first", () => {
    expect(supportActions({ phone: "09171234567", facebookUrl: "https://m.me/norteph" }).map((a) => a.kind)).toEqual([
      "call",
      "facebook",
    ]);
  });

  it("gives nothing when nothing is set", () => {
    expect(supportActions({ phone: null, facebookUrl: null })).toEqual([]);
    expect(supportActions(null)).toEqual([]);
  });

  it("leaves out a value that breaks the rules instead of linking it", () => {
    expect(supportActions({ phone: "12345", facebookUrl: "https://facebook.com.evil.example/x" })).toEqual([]);
    expect(supportActions({ phone: null, facebookUrl: "javascript:alert(1)" })).toEqual([]);
    expect(supportActions({ phone: null, facebookUrl: "https://facebook.com/\u00a0norte" })).toEqual([]);
  });
});

describe("supportContactProblem", () => {
  it("accepts blanks, a phone with spaces or dashes, and the three Facebook link forms", () => {
    expect(supportContactProblem({ phone: "", facebookUrl: "" })).toBeNull();
    expect(supportContactProblem({ phone: "0917-123 4567", facebookUrl: " https://www.facebook.com/norteph " })).toBeNull();
    expect(supportContactProblem({ phone: "", facebookUrl: "https://facebook.com/norteph" })).toBeNull();
    expect(supportContactProblem({ phone: "", facebookUrl: "https://m.me/norteph" })).toBeNull();
  });

  it("refuses a short or +63 phone and any other link", () => {
    expect(supportContactProblem({ phone: "0917123", facebookUrl: "" })).toMatch(/11 digits/);
    expect(supportContactProblem({ phone: "+639171234567", facebookUrl: "" })).toMatch(/11 digits/);
    expect(supportContactProblem({ phone: "", facebookUrl: "http://facebook.com/norteph" })).toMatch(/Facebook link/);
    expect(supportContactProblem({ phone: "", facebookUrl: "https://evil.example/norte" })).toMatch(/Facebook link/);
  });

  it("stores the phone without spaces or dashes", () => {
    expect(normalizeSupportPhone(" 0917-123 4567 ")).toBe("09171234567");
    expect(normalizeSupportPhone("  ")).toBeNull();
  });

  it("matches the database rules", () => {
    expect(SQL).toContain("'^09[0-9]{9}$'");
    expect(SQL).toContain("'^https://(www\\.facebook\\.com|facebook\\.com|m\\.me)/[!-~]+$'");
    expect(SUPPORT_PHONE_PATTERN.source).toBe("^09\\d{9}$");
    expect(SUPPORT_FACEBOOK_URL_PATTERN.source).toBe("^https:\\/\\/(www\\.facebook\\.com|facebook\\.com|m\\.me)\\/[!-~]+$");
  });
});
