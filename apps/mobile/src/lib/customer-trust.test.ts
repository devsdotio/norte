import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

import { newCustomerCapHint, newCustomerOverCapHint } from "./customer-trust";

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

describe("newCustomerOverCapHint", () => {
  it("says who pays over the limit", () => {
    expect(newCustomerOverCapHint({ goodsCapCentavos: 30000, untilDelivered: 2 })).toBe(
      "Over ₱300, you pay the store yourself for your first 2 errands.",
    );
  });
});
