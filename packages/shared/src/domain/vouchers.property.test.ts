import * as fc from "fast-check";
import { describe, it } from "vitest";
import { discountCentavos, riderSplit } from "./vouchers";

const RUNS = { numRuns: 300 };
const centavos = fc.integer({ min: 0, max: 10_000_000 });
const percent = fc.option(fc.integer({ min: 1, max: 50 }), { nil: undefined });

describe("voucher discount (properties)", () => {
  it("stays between 0 and the fee, and never above face", () => {
    fc.assert(
      fc.property(centavos, centavos, percent, (fee, face, pct) => {
        const d = discountCentavos(fee, face, pct);
        const ceiling = Math.floor((fee * (pct ?? 40)) / 100);
        return Number.isInteger(d) && d >= 0 && d <= fee && d <= face && d <= ceiling;
      }),
      RUNS,
    );
  });
  it("keeps the rider whole: cash + credit is the full fee", () => {
    fc.assert(
      fc.property(centavos, centavos, percent, (fee, face, pct) => {
        const s = riderSplit(fee, discountCentavos(fee, face, pct));
        return s.cashCentavos + s.creditCentavos === fee && s.cashCentavos >= 0;
      }),
      RUNS,
    );
  });
});
