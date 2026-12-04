import { describe, expect, it } from "vitest";

import { takeNewPicks } from "./new-picks";

describe("takeNewPicks", () => {
  it("alerts once per pick, however often the list is re-read", () => {
    const seen = new Set<string>();
    expect(takeNewPicks(seen, [{ id: "a" }])).toEqual([{ id: "a" }]);
    expect(takeNewPicks(seen, [{ id: "a" }])).toEqual([]);
    expect(takeNewPicks(seen, [{ id: "a" }, { id: "b" }])).toEqual([{ id: "b" }]);
  });

  it("returns nothing for an empty list", () => {
    expect(takeNewPicks(new Set(), [])).toEqual([]);
  });
});
