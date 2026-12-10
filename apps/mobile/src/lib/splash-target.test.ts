import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  registerSplashTarget,
  resetSplashHandoffForTests,
  splashTargetBackdrop,
  waitForSplashTarget,
} from "./splash-handoff";

const rect = () => Promise.resolve({ x: 0, y: 0, width: 40, height: 30 });

describe("splash target backdrop and wait", () => {
  beforeEach(() => {
    resetSplashHandoffForTests();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("defaults to a matching (blue) backdrop, as on the sign-in hero", () => {
    registerSplashTarget(rect);
    expect(splashTargetBackdrop()).toBe("matches");
  });

  it("remembers a differing backdrop until that target unregisters", () => {
    const off = registerSplashTarget(rect, "differs");
    expect(splashTargetBackdrop()).toBe("differs");
    off();
    expect(splashTargetBackdrop()).toBe("matches");
  });

  it("resolves at once when a target is already registered", async () => {
    registerSplashTarget(rect);
    let done = false;
    void waitForSplashTarget(1000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it("resolves as soon as a screen registers its target", async () => {
    let done = false;
    void waitForSplashTarget(1000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(50);
    expect(done).toBe(false);
    registerSplashTarget(rect, "differs");
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it("gives up after the timeout when no screen registers", async () => {
    let done = false;
    void waitForSplashTarget(250).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(249);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });
});

describe("primeSplashHandoff", () => {
  it("is readable at once but tells subscribers only after the current task", async () => {
    const { getSplashHandoff, primeSplashHandoff, subscribeSplashHandoff, resetSplashHandoffForTests } = await import(
      "./splash-handoff"
    );
    resetSplashHandoffForTests();
    let calls = 0;
    subscribeSplashHandoff(() => (calls += 1));
    primeSplashHandoff("covering");
    expect(getSplashHandoff()).toBe("covering");
    expect(calls).toBe(0);
    await Promise.resolve();
    expect(calls).toBe(1);
  });
});
