import { PHASE1_BOGO, SettlementMode, phpToCentavos } from "@norte/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

import { defaultPaymentChoice, newCustomerCapHint } from "./customer-trust";

const CAP = phpToCentavos(PHASE1_BOGO.newCustomerGoodsCapPhp);

describe("defaultPaymentChoice", () => {
  it("keeps cash on delivery at the limit", () => {
    expect(defaultPaymentChoice(CAP, CAP)).toBe(SettlementMode.RiderFrontsCod);
  });

  it("suggests paying the store over the limit", () => {
    expect(defaultPaymentChoice(CAP + 1, CAP)).toBe(SettlementMode.CustomerPaidSeller);
  });

  it("keeps cash on delivery once the customer has no limit", () => {
    expect(defaultPaymentChoice(CAP * 100, null)).toBe(SettlementMode.RiderFrontsCod);
  });
});

describe("newCustomerCapHint", () => {
  it("names the cap and the number of errands, like the server", () => {
    expect(newCustomerCapHint({ goodsCapCentavos: 30000, untilDelivered: 2 })).toBe(
      "Up to ₱300 with cash on delivery for your first 2 errands",
    );
  });

  it("reads naturally for a single errand", () => {
    expect(newCustomerCapHint({ goodsCapCentavos: 30000, untilDelivered: 1 })).toBe(
      "Up to ₱300 with cash on delivery for your first errand",
    );
  });

  it("formats thousands and centavos the way the app does elsewhere", () => {
    expect(newCustomerCapHint({ goodsCapCentavos: 150050, untilDelivered: 3 })).toBe(
      "Up to ₱1,500.50 with cash on delivery for your first 3 errands",
    );
  });
});
