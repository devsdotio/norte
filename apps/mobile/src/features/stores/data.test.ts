import { describe, expect, it } from "vitest";

import { STORES, findStore, storesFor } from "./data";

// Vitest has no __DEV__, so PROTOTYPE_MODE is false here: the same as a live build.
describe("sample stores in a live build", () => {
  it("lists none, whatever the filter", () => {
    expect(STORES.length).toBeGreaterThan(0);
    for (const filter of [null, "grocery", "food", "palengke"]) expect(storesFor(filter)).toEqual([]);
  });

  it("opens none by id", () => {
    for (const store of STORES) expect(findStore(store.id)).toBeUndefined();
  });
});
