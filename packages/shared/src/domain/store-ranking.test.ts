import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { STORE_RULES, orderByPopularity } from "./stores";

const stores = [
  { id: "a", name: "Abaca Store" },
  { id: "b", name: "Bogo Mart" },
  { id: "c", name: "Cogon Market" },
  { id: "d", name: "Dela Cruz Pharmacy" },
];

describe("orderByPopularity", () => {
  it("puts popular stores first, in the server's order, then the rest by name", () => {
    expect(orderByPopularity(stores, ["c", "a"]).map((s) => s.id)).toEqual(["c", "a", "b", "d"]);
  });

  it("is plain name order when nothing is popular yet", () => {
    expect(orderByPopularity([...stores].reverse(), []).map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("skips a popular id that isn't listed any more", () => {
    expect(orderByPopularity(stores, ["gone", "d"]).map((s) => s.id)).toEqual(["d", "a", "b", "c"]);
  });

  it("doesn't change the list it was given", () => {
    const copy = [...stores];
    orderByPopularity(stores, ["d"]);
    expect(stores).toEqual(copy);
  });
});

describe("store ranking rules", () => {
  it("the server mirrors them", () => {
    const sql = readFileSync(
      fileURLToPath(new URL("../../../../supabase/migrations/20260116090000_store_ranking.sql", import.meta.url)),
      "utf8",
    );
    expect(sql).toContain(`interval '${STORE_RULES.popularWindowDays} days'`);
    expect(sql).toContain(`>= ${STORE_RULES.popularMinCustomers}`);
    expect(sql).toContain(`limit ${STORE_RULES.recentShown}`);
  });
});
