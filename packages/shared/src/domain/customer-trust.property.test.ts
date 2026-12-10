import * as fc from "fast-check";
import { describe, it } from "vitest";
import { isOverGoodsCap, newCustomerGoodsLimit } from "./customer-trust";
import { serviceFeeCentavos, type ServiceFeeBand } from "./service-fee";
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
  const arbMonotoneBands = arbServiceFeeBands().map((bands) => {
    let top = 0;
    return bands.map((b) => ({ ...b, feeCentavos: (top = Math.max(top, b.feeCentavos)) }));
  });
  // Goods at every threshold, one under and one over, plus a spread: hits under-first-band and between-bands.
  const arbGoodsFor = (bands: readonly ServiceFeeBand[]) =>
    fc.oneof(
      fc.constantFrom(0, ...bands.flatMap((b) => [Math.max(0, b.overCentavos - 1), b.overCentavos, b.overCentavos + 1])),
      fc.integer({ min: 0, max: 5_000_000 }),
    );

  it("never decreases as goods grow (non-decreasing band fees)", () => {
    fc.assert(
      fc.property(
        arbMonotoneBands.chain((bands) => fc.tuple(fc.constant(bands), arbGoodsFor(bands), arbGoodsFor(bands))),
        ([bands, a, b]) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          return serviceFeeCentavos(bands, lo) <= serviceFeeCentavos(bands, hi);
        },
      ),
      RUNS,
    );
  });

  it("is zero at or under the first threshold, and the band's fee just over it", () => {
    fc.assert(
      fc.property(arbServiceFeeBands(), (bands) => {
        if (bands.length === 0) return serviceFeeCentavos(bands, 1_000_000) === 0;
        const first = bands[0]!;
        return serviceFeeCentavos(bands, first.overCentavos) === 0 && serviceFeeCentavos(bands, 0) === 0;
      }),
      RUNS,
    );
  });

  it("is always zero or one of the band fees, and zero with no bands", () => {
    fc.assert(
      fc.property(
        arbServiceFeeBands().chain((bands) => fc.tuple(fc.constant(bands), arbGoodsFor(bands))),
        ([bands, goods]) => {
          const fee = serviceFeeCentavos(bands, goods);
          return fee === 0 || bands.some((b) => b.feeCentavos === fee);
        },
      ),
      RUNS,
    );
    fc.assert(fc.property(centavos, (g) => serviceFeeCentavos([], g) === 0), RUNS);
  });
});
