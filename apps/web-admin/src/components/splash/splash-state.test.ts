import { describe, expect, it } from "vitest";

import { SPLASH_CONTENT_MS, SPLASH_MIN_MS, SPLASH_STALL_MS, splashPhase } from "./splash-state";

describe("splashPhase", () => {
  it("stays until the page replaces the sign-in form", () => {
    expect(splashPhase({ elapsedMs: SPLASH_MIN_MS * 2, arrivedMs: null, contentLoading: false })).toBe("loading");
  });

  it("lets the logo finish even when the page is instant", () => {
    expect(splashPhase({ elapsedMs: SPLASH_MIN_MS - 1, arrivedMs: 500, contentLoading: false })).toBe("loading");
    expect(splashPhase({ elapsedMs: SPLASH_MIN_MS, arrivedMs: 500, contentLoading: false })).toBe("leaving");
  });

  it("waits for the page's cards, but not for ever", () => {
    const elapsedMs = SPLASH_MIN_MS + SPLASH_CONTENT_MS;
    expect(splashPhase({ elapsedMs, arrivedMs: SPLASH_CONTENT_MS - 1, contentLoading: true })).toBe("loading");
    expect(splashPhase({ elapsedMs, arrivedMs: SPLASH_CONTENT_MS, contentLoading: true })).toBe("leaving");
  });

  it("offers a reload when the page never comes, and still leaves if it comes late", () => {
    expect(splashPhase({ elapsedMs: SPLASH_STALL_MS, arrivedMs: null, contentLoading: false })).toBe("stalled");
    expect(splashPhase({ elapsedMs: SPLASH_STALL_MS + 100, arrivedMs: 0, contentLoading: false })).toBe("leaving");
  });
});
