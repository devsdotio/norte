import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ canGoBack: vi.fn(), back: vi.fn(), replace: vi.fn() }));
vi.mock("expo-router", () => ({ router }));

import { goBack } from "./go-back";

describe("goBack", () => {
  beforeEach(() => vi.clearAllMocks());

  it("goes back when there is a screen to go back to", () => {
    router.canGoBack.mockReturnValue(true);
    goBack("/(customer)/(tabs)");
    expect(router.back).toHaveBeenCalledOnce();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("opens the fallback instead when the screen was opened directly (reload, link, push)", () => {
    router.canGoBack.mockReturnValue(false);
    goBack("/(customer)/(tabs)");
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith("/(customer)/(tabs)");
  });
});
