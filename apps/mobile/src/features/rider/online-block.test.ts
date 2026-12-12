import { describe, expect, it } from "vitest";

import { onlineBlock, onlineBlockCopy } from "./online-block";

const credit = { availableCentavos: 20_000, heldCentavos: 0, minOnlineCentavos: 20_000, pendingTopupCentavos: 0 };
const ready = { kycApproved: true, zoneReady: true, credit };

describe("onlineBlock (F5.7)", () => {
  it("lets a verified rider with enough credit go online", () => {
    expect(onlineBlock(ready)).toBeNull();
  });

  it("names the first thing in the way", () => {
    expect(onlineBlock({ ...ready, kycApproved: false, credit: { ...credit, availableCentavos: 0 } })).toBe("not_verified");
    expect(onlineBlock({ ...ready, credit: { ...credit, availableCentavos: 19_999 } })).toBe("low_credit");
    expect(onlineBlock({ ...ready, zoneReady: false })).toBe("no_zone");
  });

  it("leaves it to the server when the credit couldn't be read", () => {
    expect(onlineBlock({ ...ready, credit: null })).toBeNull();
  });
});

describe("onlineBlockCopy", () => {
  it("says why and offers the fix for every reason", () => {
    expect(onlineBlockCopy("low_credit", credit)).toMatchObject({ body: expect.stringContaining("₱200"), fix: "Top up" });
    expect(onlineBlockCopy("not_verified", credit).fix).toBe("See my application");
    expect(onlineBlockCopy("location_denied", credit).fix).toBe("Open settings");
    expect(onlineBlockCopy("location_off", credit).fix).toBe("Open settings");
    expect(onlineBlockCopy("no_zone", credit).fix).toBe("Try again");
  });
});
