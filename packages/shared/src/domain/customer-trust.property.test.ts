import * as fc from "fast-check";
import { describe, it } from "vitest";
import { isOverGoodsCap, newCustomerGoodsLimit } from "./customer-trust";
import { serviceFeeCentavos } from "./service-fee";
import { arbServiceFeeBands } from "../test/arbitraries";

const RUNS = { numRuns: 300 };
const centavos = fc.integer({ min: 0, max: 100_000_000 });

describe("newCustomerGoodsLimit (properties)", () => {
  it("applies the cap only below the delivered threshold", () => {
    fc.assert(
      fc.property(fc.nat(100), fc.nat(100), centavos, (deliveredCount, untilDelivered, goodsCapCentavos) => {
        const limit = newCustomerGoodsLimit(deliveredCount, { goodsCapCentavos, untilDelivered });
        return deliveredCount < untilDelivered ? limit === goodsCapCentavos : limit === null;
      }),
      RUNS,
    );
  });
});

describe("isOverGoodsCap (properties)", () => {
  it("is false for a null cap and true only strictly above a set cap", () => {
    fc.assert(
      fc.property(centavos, fc.option(centavos, { nil: null }), (total, cap) =>
        isOverGoodsCap(total, cap) === (cap !== null && total > cap)),
      RUNS,
    );
    fc.assert(fc.property(centavos, (total) => isOverGoodsCap(total, null) === false), RUNS);
    fc.assert(fc.property(centavos, (cap) => !isOverGoodsCap(cap, cap) && isOverGoodsCap(cap + 1, cap)), RUNS);
  });
});

describe("serviceFeeCentavos (properties)", () => {
  // Valid bands only need ascending thresholds; fees themselves are free-form,
  // so monotonicity holds only for non-decreasing fees.
  it("never decreases as goods grow (non-decreasing band fees)", () => {
    fc.assert(
      fc.property(
        arbServiceFeeBands().map((bands) => {
          let top = 0;
          return bands.map((b) => ({ ...b, feeCentavos: (top = Math.max(top, b.feeCentavos)) }));
        }),
        centavos,
        centavos,
        (bands, a, b) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          return serviceFeeCentavos(bands, lo) <= serviceFeeCentavos(bands, hi);
        },
      ),
      RUNS,
    );
  });

  it("is zero with no bands and always one of the band fees (or zero)", () => {
    fc.assert(
      fc.property(arbServiceFeeBands(), centavos, (bands, goods) => {
        const fee = serviceFeeCentavos(bands, goods);
        return fee === 0 || bands.some((b) => b.feeCentavos === fee);
      }),
      RUNS,
    );
    fc.assert(fc.property(centavos, (g) => serviceFeeCentavos([], g) === 0), RUNS);
  });
});
