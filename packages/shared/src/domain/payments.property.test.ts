import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RequestKind, SettlementMode } from "./enums";
import {
  PILOT_PLATFORM_COMMISSION_RATE,
  commissionOnDeliveryCentavos,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
} from "./payments";

const RUNS = { numRuns: 300 };
const centavos = fc.integer({ min: 0, max: 100_000_000 });
const kinds = [RequestKind.Pabili, RequestKind.Padeliver] as const;
const modes = [SettlementMode.RiderFrontsCod, SettlementMode.CustomerPrefundRider, SettlementMode.CustomerPaidSeller] as const;

describe("door money (properties)", () => {
  it("collects goods at the door only for pabili + rider_fronts_cod", () => {
    fc.assert(
      fc.property(fc.constantFrom(...kinds), fc.constantFrom(...modes), centavos, (kind, settlementMode, goodsCentavos) => {
        const due = doorGoodsCentavos({ kind, settlementMode, goodsCentavos });
        const collects = kind === RequestKind.Pabili && settlementMode === SettlementMode.RiderFrontsCod;
        return collects ? due === goodsCentavos : due === 0;
      }),
      RUNS,
    );
  });

  it("door total is goods due + delivery fee + service fee + tip", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...kinds),
        fc.constantFrom(...modes),
        centavos,
        centavos,
        centavos,
        centavos,
        (kind, settlementMode, goods, deliveryFeeCentavos, serviceFeeCentavos, tipCentavos) => {
          const goodsCentavos = doorGoodsCentavos({ kind, settlementMode, goodsCentavos: goods });
          const total = doorSettlementDueCentavos({ goodsCentavos, deliveryFeeCentavos, serviceFeeCentavos, tipCentavos });
          return total === goodsCentavos + deliveryFeeCentavos + serviceFeeCentavos + tipCentavos && total >= deliveryFeeCentavos;
        },
      ),
      RUNS,
    );
  });

  it("omitted service fee and tip count as zero", () => {
    fc.assert(
      fc.property(centavos, centavos, (goodsCentavos, deliveryFeeCentavos) =>
        doorSettlementDueCentavos({ goodsCentavos, deliveryFeeCentavos }) === goodsCentavos + deliveryFeeCentavos),
      RUNS,
    );
  });
});

describe("commissionOnDeliveryCentavos (properties)", () => {
  it("is 12% of the fee, rounded to the nearest centavo, never negative, never above the fee", () => {
    fc.assert(
      fc.property(centavos, (fee) => {
        const c = commissionOnDeliveryCentavos(fee);
        // Within half a centavo of the exact 12%; integer; between 0 and the fee.
        return (
          Number.isInteger(c) &&
          c >= 0 &&
          c <= fee &&
          Math.abs(c * 100 - fee * 12) <= 50
        );
      }),
      RUNS,
    );
  });

  it("uses the locked 12% pilot rate", () => {
    expect(PILOT_PLATFORM_COMMISSION_RATE).toBe(0.12);
  });

  it("never decreases as the fee grows", () => {
    fc.assert(
      fc.property(centavos, fc.nat(1_000_000), (fee, extra) =>
        commissionOnDeliveryCentavos(fee) <= commissionOnDeliveryCentavos(fee + extra)),
      RUNS,
    );
  });
});
