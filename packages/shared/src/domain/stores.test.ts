import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  STORE_RULES,
  STORE_CATEGORY_VALUES,
  STORE_STATUSES,
  checkStoreInput,
  errandCategoryForStore,
  pinMatchesStore,
  rankStores,
  storeCategoryLabel,
} from "./stores";

const MIGRATION = fileURLToPath(new URL("../../../../supabase/migrations/20260115090000_stores.sql", import.meta.url));

const S = (id: string, name: string, category = "grocery", note: string | null = null) => ({ id, name, category, note });

describe("checkStoreInput (F2.7)", () => {
  it("trims and squeezes the name, keeps empty extras as null", () => {
    expect(checkStoreInput({ name: "  Bogo   Fresh Mart ", category: "grocery", note: "  ", hours: "" })).toEqual({
      store: { name: "Bogo Fresh Mart", category: "grocery", note: null, hours: null },
    });
  });

  it("refuses a short or long name, an unknown category and long extras", () => {
    expect(checkStoreInput({ name: "A", category: "grocery" })).toEqual({ error: "Enter the store's name." });
    expect(checkStoreInput({ name: "x".repeat(81), category: "grocery" })).toHaveProperty("error");
    expect(checkStoreInput({ name: "x".repeat(80), category: "grocery" })).toHaveProperty("store");
    expect(checkStoreInput({ name: "Botika", category: "bakery" })).toEqual({ error: "Choose what kind of store it is." });
    expect(checkStoreInput({ name: "Botika", category: null })).toHaveProperty("error");
    expect(checkStoreInput({ name: "Botika", category: "pharmacy", note: "n".repeat(201) })).toHaveProperty("error");
    expect(checkStoreInput({ name: "Botika", category: "pharmacy", hours: "h".repeat(81) })).toHaveProperty("error");
  });
});

describe("store categories", () => {
  it("files a palengke errand as other, the rest as themselves", () => {
    expect(errandCategoryForStore("palengke")).toBe("other");
    expect(errandCategoryForStore("pharmacy")).toBe("pharmacy");
    expect(storeCategoryLabel("food")).toBe("Food");
    expect(storeCategoryLabel("nope")).toBe("Store");
  });
});

describe("pinMatchesStore", () => {
  const store = { lat: 11.0515, lng: 124.0055 };
  it("accepts a pin up to 150 m away and refuses one further", () => {
    expect(pinMatchesStore({ lat: 11.0515 + 0.0013, lng: 124.0055 }, store)).toBe(true); // ~145 m
    expect(pinMatchesStore({ lat: 11.0515 + 0.0014, lng: 124.0055 }, store)).toBe(false); // ~156 m
  });
});

describe("rankStores", () => {
  const stores = [
    S("a", "Bogo Fresh Mart"),
    S("b", "Botika ni Aling Nena", "pharmacy"),
    S("c", "Cogon Public Market", "palengke", "near the plaza"),
    S("d", "Mercury Drug", "pharmacy"),
  ];

  it("with no text, puts recents first in their order, then the rest by name", () => {
    expect(rankStores(stores, "", ["d", "c"]).map((s) => s.id)).toEqual(["d", "c", "a", "b"]);
  });

  it("ranks name starts, then word starts, then contains, then category or landmark", () => {
    expect(rankStores(stores, "bo").map((s) => s.id)).toEqual(["a", "b"]);
    expect(rankStores(stores, "market").map((s) => s.id)).toEqual(["c"]);
    expect(rankStores(stores, "ena").map((s) => s.id)).toEqual(["b"]);
    expect(rankStores(stores, "pharm").map((s) => s.id)).toEqual(["b", "d"]);
    expect(rankStores(stores, "plaza").map((s) => s.id)).toEqual(["c"]);
    expect(rankStores(stores, "zzz")).toEqual([]);
  });

  it("puts a matching recent first, ignores case and accents, and drops duplicates", () => {
    expect(rankStores(stores, "o", ["d"]).map((s) => s.id)[0]).toBe("a");
    expect(rankStores(stores, "MERC", ["d"]).map((s) => s.id)).toEqual(["d"]);
    expect(rankStores([S("e", "Panadería Bogo"), S("e", "Panadería Bogo")], "panaderia").map((s) => s.id)).toEqual(["e"]);
  });
});

describe("the server mirrors these rules", () => {
  const sql = readFileSync(MIGRATION, "utf8");
  it("has the same statuses, categories and limits", () => {
    expect(sql).toContain(`status in (${STORE_STATUSES.map((s) => `'${s}'`).join(", ")})`);
    expect(sql).toContain(`category in (${STORE_CATEGORY_VALUES.map((c) => `'${c}'`).join(", ")})`);
    expect(sql).toContain(`char_length(name) between ${STORE_RULES.nameMinChars} and ${STORE_RULES.nameMaxChars}`);
    expect(sql).toContain(`char_length(note) <= ${STORE_RULES.noteMaxChars}`);
    expect(sql).toContain(`char_length(hours) <= ${STORE_RULES.hoursMaxChars}`);
    expect(sql).toContain(`>= ${STORE_RULES.customerAddsPerDay} then`);
    expect(sql).toContain(`> ${STORE_RULES.pinMatchMeters} then`);
    expect(sql).toContain(`limit ${STORE_RULES.recentShown}`);
  });
});
