import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getSplashHandoff,
  measureSplashTarget,
  registerSplashTarget,
  resetSplashHandoffForTests,
  setSplashHandoff,
  splashExitPlan,
  splashFlight,
  subscribeSplashHandoff,
  withTimeout,
} from "./splash-handoff";

describe("splash hand-off", () => {
  beforeEach(() => resetSplashHandoffForTests());

  it("starts with no splash and notifies listeners on change", () => {
    expect(getSplashHandoff()).toBe("none");
    const seen: string[] = [];
    const off = subscribeSplashHandoff(() => seen.push(getSplashHandoff()));
    setSplashHandoff("covering");
    setSplashHandoff("leaving");
    setSplashHandoff("leaving");
    off();
    setSplashHandoff("landed");
    expect(seen).toEqual(["covering", "leaving"]);
  });

  it("measures the registered target, and only that one", async () => {
    expect(await measureSplashTarget()).toBeNull();
    const rect = { x: 24, y: 60, width: 29, height: 24 };
    const off = registerSplashTarget(() => Promise.resolve(rect));
    expect(await measureSplashTarget()).toEqual(rect);
    off();
    expect(await measureSplashTarget()).toBeNull();
  });

  it("gives up on a target that never answers", async () => {
    vi.useFakeTimers();
    registerSplashTarget(() => new Promise(() => undefined));
    const result = measureSplashTarget(100);
    vi.advanceTimersByTime(100);
    expect(await result).toBeNull();
    vi.useRealTimers();
  });

  it("uses the fallback when a step never answers, so the splash can't get stuck", async () => {
    vi.useFakeTimers();
    const hung = withTimeout(new Promise<number>(() => undefined), 200, 1.03);
    vi.advanceTimersByTime(200);
    expect(await hung).toBe(1.03);
    vi.useRealTimers();
  });

  it("uses the answer when it comes in time, and the fallback when it fails", async () => {
    expect(await withTimeout(Promise.resolve(0.9), 200, 1)).toBe(0.9);
    expect(await withTimeout(Promise.reject(new Error("x")), 200, 1)).toBe(1);
  });

  it("flies into the target when there is one, zooms through otherwise, fades under Reduce motion", () => {
    const rect = { x: 0, y: 0, width: 10, height: 10 };
    expect(splashExitPlan({ target: rect, reduceMotion: false })).toBe(
      "flight",
    );
    expect(splashExitPlan({ target: null, reduceMotion: false })).toBe("zoom");
    expect(splashExitPlan({ target: rect, reduceMotion: true })).toBe("fade");
  });

  it("moves the emblem's centre onto the target's centre and scales it to the target's width", () => {
    const from = { cx: 200, cy: 400, width: 150 };
    const to = { x: 24, y: 60, width: 30, height: 24 };
    // Scaling about the emblem's own centre: the shift is just centre to centre.
    expect(splashFlight(from, to, { x: 200, y: 400 })).toEqual({
      dx: -161,
      dy: -328,
      scale: 0.2,
    });
  });

  it("lands exactly on the target when the layer scales about its own centre, not the emblem's", () => {
    const from = { cx: 194, cy: 385, width: 154.5 };
    const to = { x: 24.5, y: 21, width: 29, height: 23.8 };
    const pivot = { x: 187.5, y: 406 }; // centre of a 375 × 812 layer
    const { dx, dy, scale } = splashFlight(from, to, pivot);
    // transform [translate(dx, dy), scale(s)] about the pivot: p' = pivot + d + s·(p − pivot)
    const landedX = pivot.x + dx + scale * (from.cx - pivot.x);
    const landedY = pivot.y + dy + scale * (from.cy - pivot.y);
    expect(landedX).toBeCloseTo(to.x + to.width / 2, 6);
    expect(landedY).toBeCloseTo(to.y + to.height / 2, 6);
    expect(scale * from.width).toBeCloseTo(to.width, 6);
  });
});
