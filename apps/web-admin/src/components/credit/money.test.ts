import { describe, expect, it } from "vitest";

import { peso, pesoInputToCentavos } from "./money";

describe("peso input", () => {
  it("reads what ops types", () => {
    expect(pesoInputToCentavos("500")).toBe(50_000);
    expect(pesoInputToCentavos("₱1,250.50")).toBe(125_050);
    expect(pesoInputToCentavos("-200")).toBe(-20_000);
    expect(pesoInputToCentavos("+0.5")).toBe(50);
  });

  it("refuses what isn't an amount", () => {
    expect(pesoInputToCentavos("")).toBeNaN();
    expect(pesoInputToCentavos("abc")).toBeNaN();
    expect(pesoInputToCentavos("1.234")).toBeNaN();
    expect(pesoInputToCentavos("1e3")).toBeNaN();
  });

  it("shows pesos with two decimals", () => {
    expect(peso(125_050)).toBe("₱1,250.50");
  });
});
