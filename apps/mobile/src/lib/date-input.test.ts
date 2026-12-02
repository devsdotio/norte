import { describe, expect, it } from "vitest";

import { formatDateDigits } from "./date-input";

describe("formatDateDigits", () => {
  it.each([
    ["", ""],
    ["2", "2"],
    ["2027", "2027"],
    ["20270", "2027-0"],
    ["202703", "2027-03"],
    ["2027031", "2027-03-1"],
    ["20270315", "2027-03-15"],
  ])("formats %j as %j", (input, expected) => {
    expect(formatDateDigits(input)).toBe(expected);
  });

  it("ignores typed dashes and other characters", () => {
    expect(formatDateDigits("2027-03-15")).toBe("2027-03-15");
    expect(formatDateDigits("2027/03/15")).toBe("2027-03-15");
  });

  it("stops at eight digits", () => {
    expect(formatDateDigits("2027031599")).toBe("2027-03-15");
  });
});
