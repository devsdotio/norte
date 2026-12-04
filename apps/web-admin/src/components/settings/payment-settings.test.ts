import { describe, expect, it } from "vitest";

import { paymentSettingsProblem } from "./payment-settings";

const ok = {
  gcashAccountName: "Norte Bogo",
  gcashNumber: "0917 123 4567",
  minOnlineCreditCentavos: 20_000,
  topupMinCentavos: 10_000,
  topupMaxCentavos: 500_000,
};

describe("payment settings form", () => {
  it("accepts the pilot defaults with a GCash account", () => {
    expect(paymentSettingsProblem(ok)).toBeNull();
    expect(paymentSettingsProblem({ ...ok, gcashAccountName: "", gcashNumber: "" })).toBeNull();
  });

  it("needs both GCash fields and a real number", () => {
    expect(paymentSettingsProblem({ ...ok, gcashNumber: "" })).toMatch(/both/);
    expect(paymentSettingsProblem({ ...ok, gcashNumber: "0817 123 4567" })).toMatch(/09/);
  });

  it("checks the amounts", () => {
    expect(paymentSettingsProblem({ ...ok, topupMinCentavos: 0 })).toMatch(/above zero/);
    expect(paymentSettingsProblem({ ...ok, topupMaxCentavos: 5_000 })).toMatch(/not more than/);
    expect(paymentSettingsProblem({ ...ok, minOnlineCreditCentavos: Number.NaN })).toMatch(/pesos/);
  });
});
