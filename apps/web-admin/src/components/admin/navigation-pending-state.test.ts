import { describe, expect, it } from "vitest";

import {
  derivePendingPhase,
  isTargetArrived,
  normalizeHref,
  pathOf,
} from "./navigation-pending-state";

describe("navigation-pending-state", () => {
  it("extracts pathname and normalizes href with or without query", () => {
    expect(pathOf("/riders?status=pending&page=2")).toBe("/riders");
    expect(pathOf("/finance")).toBe("/finance");
    expect(normalizeHref("/riders", "")).toBe("/riders");
    expect(normalizeHref("/riders", "status=approved")).toBe("/riders?status=approved");
    expect(normalizeHref("/riders", "?status=approved")).toBe("/riders?status=approved");
  });

  it("detects cross-route arrival and exact same-page filter arrival", () => {
    expect(isTargetArrived({ href: "/riders", isRefresh: false }, "/riders")).toBe(true);
    expect(isTargetArrived({ href: "/riders", isRefresh: false }, "/riders?status=pending")).toBe(true);
    expect(isTargetArrived({ href: "/riders?status=pending", isRefresh: false }, "/riders?status=pending")).toBe(true);
    expect(isTargetArrived({ href: "/riders?status=pending", isRefresh: false }, "/riders")).toBe(false);
    expect(isTargetArrived({ href: "/finance", isRefresh: false }, "/riders")).toBe(false);
  });

  it("does not short-circuit a same-URL refresh against the already-mounted URL", () => {
    expect(isTargetArrived({ href: "/riders", isRefresh: true }, "/riders")).toBe(false);
    expect(
      isTargetArrived({ href: "/riders?status=pending", isRefresh: true }, "/riders?status=pending"),
    ).toBe(false);
  });

  it("derives idle, bar, skeleton, and stalled phases correctly", () => {
    expect(
      derivePendingPhase({ pendingHref: null, currentPath: "/", timerStage: "skeleton" }),
    ).toBe("idle");
    expect(
      derivePendingPhase({ pendingHref: "/finance", currentPath: "/", timerStage: "bar" }),
    ).toBe("bar");
    expect(
      derivePendingPhase({ pendingHref: "/finance", currentPath: "/", timerStage: "skeleton" }),
    ).toBe("skeleton");
    expect(
      derivePendingPhase({ pendingHref: "/finance", currentPath: "/", timerStage: "stalled" }),
    ).toBe("stalled");
  });

  it("keeps same-page searches on the slim bar instead of showing a full-page skeleton", () => {
    expect(
      derivePendingPhase({
        pendingHref: "/riders?status=pending",
        currentPath: "/riders",
        timerStage: "skeleton",
      }),
    ).toBe("bar");
    expect(
      derivePendingPhase({
        pendingHref: "/riders?status=pending",
        currentPath: "/riders",
        timerStage: "stalled",
      }),
    ).toBe("stalled");
  });
});
