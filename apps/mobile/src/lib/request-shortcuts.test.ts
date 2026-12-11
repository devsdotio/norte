import { RequestKind } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { QUICK_ITEMS, addQuickItem, budgetPresetsPhp, guessCategory, hasQuickItem } from "./request-shortcuts";

describe("quick items", () => {
  it("has items for both services", () => {
    expect(QUICK_ITEMS[RequestKind.Pabili].length).toBeGreaterThan(0);
    expect(QUICK_ITEMS[RequestKind.Padeliver].length).toBeGreaterThan(0);
  });

  it("adds an item on a new line, once", () => {
    expect(addQuickItem("", "Rice")).toBe("Rice");
    expect(addQuickItem("2 kg sugar", "Rice")).toBe("2 kg sugar\nRice");
    expect(addQuickItem("2 kg sugar\n", "Rice")).toBe("2 kg sugar\nRice");
    expect(addQuickItem("rice\neggs", "Rice")).toBe("rice\neggs");
    expect(addQuickItem("bread, rice", "Rice")).toBe("bread, rice");
  });

  it("knows when an item is already listed", () => {
    expect(hasQuickItem("Rice\nEggs", "eggs")).toBe(true);
    expect(hasQuickItem("2 kg rice", "Rice")).toBe(false);
  });
});

describe("guessCategory", () => {
  it("guesses from common words", () => {
    expect(guessCategory("2 kg rice, 1 dozen eggs")).toBe("grocery");
    expect(guessCategory("Jollibee chickenjoy bucket")).toBe("food");
    expect(guessCategory("Biogesic 10 tablets")).toBe("pharmacy");
  });

  it("puts medicine first in a mixed list", () => {
    expect(guessCategory("bread and paracetamol")).toBe("pharmacy");
  });

  it("returns null when nothing matches", () => {
    expect(guessCategory("a birthday card")).toBeNull();
    expect(guessCategory("")).toBeNull();
  });
});

describe("budgetPresetsPhp", () => {
  it("offers the usual amounts without a limit", () => {
    expect(budgetPresetsPhp(null)).toEqual([200, 500, 1000, 2000]);
  });

  it("never offers more than a new customer's limit", () => {
    expect(budgetPresetsPhp(300)).toEqual([200, 300]);
    expect(budgetPresetsPhp(150)).toEqual([150]);
    expect(budgetPresetsPhp(0)).toEqual([200, 500, 1000, 2000]);
  });
});
