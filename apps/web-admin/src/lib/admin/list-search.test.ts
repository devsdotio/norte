import { describe, expect, it } from "vitest";

import { matchesQuery, queryParam } from "./list-search";

describe("matchesQuery", () => {
  it("matches everything on an empty query", () => {
    expect(matchesQuery("  ", [null])).toBe(true);
  });
  it("ignores case and missing fields", () => {
    expect(matchesQuery("ana", [null, "Juana Cruz"])).toBe(true);
    expect(matchesQuery("pedro", [undefined, "Juana Cruz"])).toBe(false);
  });
  it("finds a phone number however it is written", () => {
    for (const q of ["09171234567", "+63 917 123 4567", "639171234567", "917-123"]) {
      expect(matchesQuery(q, ["Juana", "639171234567"])).toBe(true);
    }
    expect(matchesQuery("0918", ["639171234567"])).toBe(false);
  });
  it("doesn't treat a lone 0 or +63 as a phone search", () => {
    expect(matchesQuery("+63", ["Juana", "0917"])).toBe(false);
  });
});

describe("queryParam", () => {
  it("trims one value and drops repeated or missing ones", () => {
    expect(queryParam(" ana ")).toBe("ana");
    expect(queryParam(["a", "b"])).toBe("");
    expect(queryParam(undefined)).toBe("");
  });
});
