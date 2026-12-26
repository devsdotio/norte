import { describe, expect, it } from "vitest";

import { allRows, PAGE_ROWS } from "./paged";

/** A fake PostgREST table: answers each `range(from, to)` with that slice, at most PAGE_ROWS rows. */
function table(count: number) {
  const rows = Array.from({ length: count }, (_, i) => ({ n: i }));
  const asked: [number, number][] = [];
  const page = async (from: number, to: number) => {
    asked.push([from, to]);
    return { data: rows.slice(from, Math.min(to + 1, from + PAGE_ROWS)), error: null };
  };
  return { page, asked };
}

describe("allRows", () => {
  it("reads past the 1,000-row cap of one request", async () => {
    const { page, asked } = table(2_345);
    const rows = await allRows(page);
    expect(rows).toHaveLength(2_345);
    expect(rows[2_344]).toEqual({ n: 2_344 });
    expect(asked).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("asks once more after an exactly full page, then stops on the empty one", async () => {
    const { page, asked } = table(1_000);
    expect(await allRows(page)).toHaveLength(1_000);
    expect(asked).toHaveLength(2);
  });

  it("reads an empty table in one request", async () => {
    const { page, asked } = table(0);
    expect(await allRows(page)).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it("throws the database error instead of returning a short list", async () => {
    let calls = 0;
    const failing = async () => {
      calls += 1;
      return calls === 1
        ? { data: Array.from({ length: PAGE_ROWS }, () => ({})), error: null }
        : { data: null, error: { message: "timeout" } };
    };
    await expect(allRows(failing)).rejects.toThrow("timeout");
  });
});
