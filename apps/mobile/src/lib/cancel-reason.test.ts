import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { cancelReasonText } = await import("./cancel-reason");

describe("cancelReasonText (F7.4)", () => {
  it("shows the reason ops gave", () => {
    expect(cancelReasonText({ note: " Rider's motorbike broke down ", actorId: "admin-1" }, "cust-1")).toBe(
      "Cancelled by Norte: Rider's motorbike broke down",
    );
  });

  it("explains the no-rider timeout", () => {
    expect(cancelReasonText({ note: "timeout", actorId: null }, "cust-1")).toBe(
      "No rider took this errand in time, so it was cancelled.",
    );
  });

  it("says nothing for the customer's own cancel, a missing note or no event", () => {
    expect(cancelReasonText({ note: "changed my mind", actorId: "cust-1" }, "cust-1")).toBeNull();
    expect(cancelReasonText({ note: null, actorId: "admin-1" }, "cust-1")).toBeNull();
    expect(cancelReasonText({ note: "   ", actorId: "admin-1" }, "cust-1")).toBeNull();
    expect(cancelReasonText({ note: "something", actorId: null }, "cust-1")).toBeNull();
    expect(cancelReasonText(null, "cust-1")).toBeNull();
  });
});
