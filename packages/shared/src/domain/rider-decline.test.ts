import { describe, expect, it } from "vitest";

import { RIDER_DECLINE_REASON_MAX, RIDER_DECLINE_SUGGESTIONS, riderDeclineReason } from "./rider-decline";

describe("rider decline reason (F2.3, 20251227090000)", () => {
  it("trims the reason the rider typed or picked", () => {
    expect(riderDeclineReason("  Too far from me  ")).toEqual({ ok: true, reason: "Too far from me" });
  });

  it("asks for a reason when it is blank", () => {
    expect(riderDeclineReason("   ")).toEqual({ ok: false, error: "Say why you are declining." });
  });

  it("refuses a reason longer than the database keeps", () => {
    expect(riderDeclineReason("x".repeat(RIDER_DECLINE_REASON_MAX + 1))).toEqual({
      ok: false,
      error: `Keep the reason under ${RIDER_DECLINE_REASON_MAX} characters.`,
    });
    expect(riderDeclineReason("x".repeat(RIDER_DECLINE_REASON_MAX)).ok).toBe(true);
  });

  it("offers short suggestions that are valid reasons", () => {
    expect(RIDER_DECLINE_SUGGESTIONS.length).toBeGreaterThanOrEqual(3);
    for (const s of RIDER_DECLINE_SUGGESTIONS) expect(riderDeclineReason(s).ok).toBe(true);
  });
});
