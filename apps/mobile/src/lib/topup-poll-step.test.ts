import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));
vi.mock("expo-linking", () => ({ openURL: vi.fn() }));

const { XENDIT_TOPUP_POLL_MAX_MS, topupPollStep } = await import("./rider-credit");

describe("topupPollStep (F6.3 credit screen poll)", () => {
  it("keeps polling a pending top-up inside the window", () => {
    expect(topupPollStep("pending", 0)).toBe("keep_polling");
    expect(topupPollStep("pending", XENDIT_TOPUP_POLL_MAX_MS)).toBe("keep_polling");
  });

  it("gives up on a still-pending top-up only after the window", () => {
    expect(topupPollStep("pending", XENDIT_TOPUP_POLL_MAX_MS + 1)).toBe("give_up");
  });

  it("is done as soon as the check finds it settled, even long after the window", () => {
    // Back from GCash after more than 2 minutes: the fetch comes first, so a paid top-up reads as done.
    expect(topupPollStep("approved", XENDIT_TOPUP_POLL_MAX_MS * 5)).toBe("done");
    for (const status of ["rejected", "expired", "failed", "cancelled", "review"] as const) {
      expect(topupPollStep(status, 0)).toBe("done");
    }
  });

  it("treats an unreadable check as still pending", () => {
    expect(topupPollStep(null, 1_000)).toBe("keep_polling");
    expect(topupPollStep(null, XENDIT_TOPUP_POLL_MAX_MS + 1)).toBe("give_up");
  });
});
