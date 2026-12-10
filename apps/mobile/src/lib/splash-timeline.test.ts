import { uiMotion } from "@norte/shared";
import { beforeEach, describe, expect, it } from "vitest";

import {
  hasSplashPlayed,
  markSplashPlayed,
  resetSplashForTests,
  splashExit,
  splashPhase,
  splashTimeline,
  springSettleMs,
} from "./splash-timeline";

describe("splash timeline", () => {
  beforeEach(() => resetSplashForTests());

  it("traces each piece slowly enough to follow (about a second to settle)", () => {
    const ms = springSettleMs(uiMotion.splash.draw);
    expect(ms).toBeGreaterThanOrEqual(900);
    expect(ms).toBeLessThanOrEqual(1200);
  });

  it("staggers the three pieces and closes each after it starts", () => {
    const t = splashTimeline();
    expect(t.pieceStart).toEqual({ top: 150, middle: 350, base: 550 });
    for (const k of ["top", "middle", "base"] as const) {
      expect(t.pieceClose[k]).toBeGreaterThan(t.pieceStart[k]);
    }
  });

  it("lasts 2 s and holds the finished emblem after the last piece closes", () => {
    const t = splashTimeline();
    expect(t.finishedAt).toBe(2000);
    expect(t.pieceClose.base).toBeLessThan(1500);
    expect(t.finishedAt - t.pieceClose.base).toBeGreaterThanOrEqual(400);
  });

  it("drifts the finished emblem toward the viewer from the last close to the end", () => {
    const t = splashTimeline();
    expect(t.driftFrom).toBe(t.pieceClose.base);
    expect(t.driftFrom).toBeLessThan(t.finishedAt);
  });

  it("zooms through on exit, picking up at the drift's speed so there is no pause", () => {
    const t = splashTimeline();
    const exit = splashExit(false);
    expect(exit.scaleTo).toBeGreaterThan(1.1);
    expect(exit.duration).toBe(450);
    // Emblem scale speed (per ms) at the end of the drift and at the start of the exit.
    const driftSpeed = (uiMotion.splash.drift - 1) / (t.finishedAt - t.driftFrom);
    const [x1, y1] = exit.curve;
    const exitSpeed =
      uiMotion.splash.drift * (exit.scaleTo - 1) * (y1 / x1) / exit.duration;
    expect(exitSpeed / driftSpeed).toBeGreaterThan(0.75);
    expect(exitSpeed / driftSpeed).toBeLessThan(1.35);
    // And it speeds up into the next screen.
    const [, , x2, y2] = exit.curve;
    expect((1 - y2) / (1 - x2)).toBeGreaterThan(1);
  });

  it("flies into the next screen's logo in about 0.6 s, easing in and out", () => {
    const { duration, curve } = uiMotion.splash.flight;
    expect(duration).toBeGreaterThanOrEqual(500);
    expect(duration).toBeLessThanOrEqual(700);
    const [x1, y1, x2, y2] = curve;
    expect(y1 / x1).toBeLessThan(0.5); // starts gently
    expect((1 - y2) / (1 - x2)).toBeLessThan(0.5); // lands softly
  });

  it("exits with a plain quick fade under Reduce motion", () => {
    expect(splashExit(true)).toEqual({
      duration: 150,
      scaleTo: 1,
      curve: [0, 0, 1, 1],
    });
  });

  it("caps a stalled animation with a safety limit well after the normal finish", () => {
    const t = splashTimeline();
    expect(t.safetyMs).toBe(5000);
    expect(t.safetyMs).toBeGreaterThan(t.finishedAt * 2);
  });

  it("keeps animating even when sign-in is already ready", () => {
    expect(
      splashPhase({
        animationDone: false,
        holdMs: 0,
        ready: true,
        reduceMotion: false,
      }),
    ).toBe("animating");
  });

  it("leaves when done and ready, holds while waiting, then shows the spinner", () => {
    expect(
      splashPhase({
        animationDone: true,
        holdMs: 0,
        ready: true,
        reduceMotion: false,
      }),
    ).toBe("done");
    expect(
      splashPhase({
        animationDone: true,
        holdMs: 0,
        ready: false,
        reduceMotion: false,
      }),
    ).toBe("holding");
    expect(
      splashPhase({
        animationDone: true,
        holdMs: uiMotion.splash.waitSpinnerAfter,
        ready: false,
        reduceMotion: false,
      }),
    ).toBe("waiting");
  });

  it("never goes back to animating once the animation has reported done", () => {
    // A wall clock that steps backwards must not strand the splash: only the animation's own signal counts.
    expect(
      splashPhase({
        animationDone: true,
        holdMs: -5000,
        ready: false,
        reduceMotion: false,
      }),
    ).toBe("holding");
    expect(
      splashPhase({
        animationDone: true,
        holdMs: -5000,
        ready: true,
        reduceMotion: false,
      }),
    ).toBe("done");
  });

  it("skips the animation when reduce motion is on", () => {
    expect(
      splashPhase({
        animationDone: false,
        holdMs: 0,
        ready: true,
        reduceMotion: true,
      }),
    ).toBe("done");
    expect(
      splashPhase({
        animationDone: false,
        holdMs: 0,
        ready: false,
        reduceMotion: true,
      }),
    ).toBe("holding");
  });

  it("plays once per cold start", () => {
    expect(hasSplashPlayed()).toBe(false);
    markSplashPlayed();
    expect(hasSplashPlayed()).toBe(true);
  });
});
