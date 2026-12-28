import { describe, expect, it } from "vitest";

import { minutesInput, paymentSettingsProblem } from "./payment-settings";

const ok = {
  gcashAccountName: "Norte Bogo",
  gcashNumber: "0917 123 4567",
  minOnlineCreditCentavos: 20_000,
  topupMinCentavos: 10_000,
  topupMaxCentavos: 500_000,
};

describe("payment settings form — PayMongo expiry (F6.3)", () => {
  it("accepts 10 to 1,440 whole minutes", () => {
    for (const minutes of [10, 30, 1440]) {
      expect(paymentSettingsProblem({ ...ok, onlinePaymentExpiryMinutes: minutes })).toBeNull();
    }
  });

  it("refuses anything outside the range or not whole", () => {
    for (const minutes of [9, 1441, 0, 15.5, Number.NaN]) {
      expect(paymentSettingsProblem({ ...ok, onlinePaymentExpiryMinutes: minutes })).toMatch(/10 and 1,440 minutes/);
    }
  });

  it("reads whole minutes only", () => {
    expect(minutesInput("30")).toBe(30);
    expect(minutesInput(" 1,440 ")).toBe(1440);
    expect(minutesInput("15.5")).toBeNaN();
    expect(minutesInput("")).toBeNaN();
    expect(minutesInput("-10")).toBeNaN();
  });
});
