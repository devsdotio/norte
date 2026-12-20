import { describe, expect, it } from "vitest";

import { homeState, openPicks } from "./home-state";

const NOW = Date.parse("2026-12-12T04:00:00Z");
const pick = (id: string, secondsLeft: number | null) => ({
  id,
  confirmExpiresAt: secondsLeft == null ? null : new Date(NOW + secondsLeft * 1000).toISOString(),
});
const base = { incoming: [], active: [], online: false, nowMs: NOW };

describe("homeState (F5.7)", () => {
  it("waits for the first read before saying anything", () => {
    expect(homeState({ ...base, incoming: null }).kind).toBe("loading");
    expect(homeState({ ...base, online: null }).kind).toBe("loading");
  });

  it("shows the job in hand first, even with a new pick (one job at a time)", () => {
    const state = homeState({ ...base, incoming: [pick("p", 60)], active: [pick("a", null)], online: true });
    expect(state).toMatchObject({ kind: "job", job: { id: "a" } });
  });

  it("shows a new pick when there is no job in hand", () => {
    const state = homeState({ ...base, incoming: [pick("p", 60)], online: true });
    expect(state).toMatchObject({ kind: "pick", job: { id: "p" } });
  });

  it("shows the pick with the least time left", () => {
    expect(homeState({ ...base, incoming: [pick("slow", 200), pick("fast", 30)] })).toMatchObject({ job: { id: "fast" } });
  });

  it("does not let a pick whose time ran out hide the current job", () => {
    const state = homeState({ ...base, incoming: [pick("late", 0)], active: [pick("a", null)], online: true });
    expect(state).toMatchObject({ kind: "job", job: { id: "a" } });
    expect(homeState({ ...base, incoming: [pick("late", -5)], online: true }).kind).toBe("waiting");
  });

  it("is waiting when online and idle, offline otherwise", () => {
    expect(homeState({ ...base, online: true }).kind).toBe("waiting");
    expect(homeState(base).kind).toBe("offline");
  });

  it("shows a job even if the rider is offline", () => {
    expect(homeState({ ...base, active: [pick("a", null)] }).kind).toBe("job");
  });
});

describe("openPicks (the Jobs count)", () => {
  it("counts only picks that can still be accepted", () => {
    expect(openPicks([pick("a", 10), pick("b", 0), pick("c", null)], NOW).map((p) => p.id)).toEqual(["a", "c"]);
    expect(openPicks(null, NOW)).toEqual([]);
  });
});
