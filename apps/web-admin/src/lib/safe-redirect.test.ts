import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-redirect";

describe("safeNextPath", () => {
  it("keeps a same-site path with its query", () => {
    expect(safeNextPath("/errands?tab=settle")).toBe("/errands?tab=settle");
    expect(safeNextPath("/kyc")).toBe("/kyc");
  });

  it("falls back to / when there is nothing or no leading slash", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath("")).toBe("/");
    expect(safeNextPath("https://evil.com")).toBe("/");
    expect(safeNextPath("evil.com")).toBe("/");
  });

  it("refuses protocol-relative and backslash forms", () => {
    expect(safeNextPath("//evil.com")).toBe("/");
    expect(safeNextPath("/\\evil.com")).toBe("/");
  });

  it("refuses a tab or newline that a browser would strip into //evil.com", () => {
    expect(safeNextPath("/\t/evil.com")).toBe("/");
    expect(safeNextPath("/\n/evil.com")).toBe("/");
    expect(safeNextPath("/\r/evil.com")).toBe("/");
    // What ?next=/%09/evil.com decodes to.
    expect(safeNextPath(decodeURIComponent("/%09/evil.com"))).toBe("/");
  });
});
