import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ON_HOLD_TEXT, isOnHoldError, isOnHoldStatus } from "./customer-hold";
import { friendlyError } from "./friendly-errors";

// The server's refusal, as customer_order_gate raises it.
const GATE_SQL = readFileSync(
  join(__dirname, "../../../../supabase/migrations/20251206100000_customer_starter_cap.sql"),
  "utf8",
);
const SERVER_MESSAGE = "Your account is on hold. Contact Norte support.";

describe("customer on hold", () => {
  it("recognises the server's refusal of a new errand", () => {
    expect(GATE_SQL).toContain(`raise exception '${SERVER_MESSAGE}'`);
    expect(isOnHoldError(SERVER_MESSAGE)).toBe(true);
    expect(isOnHoldError(friendlyError(SERVER_MESSAGE))).toBe(true);
  });

  it("does not mistake other errors for it", () => {
    expect(isOnHoldError("That rider just went offline. Please pick another one.")).toBe(false);
    expect(isOnHoldError(null)).toBe(false);
  });

  it("reads only 'suspended' as on hold", () => {
    expect(isOnHoldStatus("suspended")).toBe(true);
    expect(isOnHoldStatus("active")).toBe(false);
    expect(isOnHoldStatus(null)).toBe(false);
  });

  it("tells the customer what still works and who to contact", () => {
    expect(ON_HOLD_TEXT).toMatch(/on hold/);
    expect(ON_HOLD_TEXT).toMatch(/already under way carry on/);
    expect(ON_HOLD_TEXT).toMatch(/Contact Norte support/);
  });
});
