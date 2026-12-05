import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ AppState: { addEventListener: vi.fn(), currentState: "active" } }));
vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

import { liveErrandsTopic } from "./use-live-errands";

describe("liveErrandsTopic", () => {
  it("gives two subscriptions to the same rider different channel names", () => {
    const key = "rider_id=eq.54c50151-beed-4b0e-b701-10621cbb523a";
    expect(liveErrandsTopic(key, 0)).not.toBe(liveErrandsTopic(key, 1));
  });

  it("keeps the filter in the name", () => {
    expect(liveErrandsTopic("id=eq.abc", 3)).toBe("errands:id=eq.abc:3");
  });
});
