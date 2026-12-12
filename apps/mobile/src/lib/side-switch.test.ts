import { KycStatus } from "@norte/shared";
import { describe, expect, it, vi } from "vitest";

import { ENTRY_PATH, entryRoute, type EntryState } from "./entry-route";
import {
  SWITCH_MESSAGES,
  switchDecision,
  switchSide,
  type SwitchDeps,
} from "./side-switch";

type Presence = Awaited<ReturnType<SwitchDeps["fetchOwnRiderPresence"]>>;

function presence(online: boolean): Presence {
  return {
    riderId: "r1",
    zoneId: "z1",
    online,
    declaredCashCentavos: 0,
    reservedFloatCentavos: 0,
    lastLocationAt: null,
  };
}

/** A rider (has a rider row) on the rider side, by default online with no job. */
function deps(over: Partial<SwitchDeps> & { online?: boolean; activeJobs?: number } = {}) {
  const calls: string[] = [];
  const { online = true, activeJobs = 0, ...rest } = over;
  const d: SwitchDeps = {
    source: "account",
    canRide: true,
    fetchOwnRiderPresence: vi.fn(async () => presence(online)),
    fetchActiveErrands: vi.fn(async () => ({ errands: Array.from({ length: activeJobs }, () => ({})) })),
    setRiderOnline: vi.fn(async (input: { online: boolean; zoneId: string }) => {
      calls.push(`setRiderOnline:${String(input.online)}`);
      return {};
    }),
    confirm: vi.fn(async () => true),
    tell: vi.fn(),
    setSide: vi.fn(async (side) => {
      calls.push(`setSide:${side}`);
    }),
    startRider: vi.fn(async () => {
      calls.push("startRider");
    }),
    replace: vi.fn((href: typeof ENTRY_PATH) => {
      calls.push(`replace:${href}`);
    }),
    ...rest,
  };
  return { d, calls };
}

describe("side-switch", () => {
  it("goes offline before ordering", async () => {
    const { d, calls } = deps({ online: true });
    await expect(switchSide("customer", d)).resolves.toBe("switched");
    expect(d.confirm).toHaveBeenCalledTimes(1);
    expect(d.setRiderOnline).toHaveBeenCalledWith(expect.objectContaining({ online: false }));
    expect(calls).toEqual(["setRiderOnline:false", "setSide:customer", "replace:/entry"]);
  });

  it("refuses while a job is active", async () => {
    const { d } = deps({ activeJobs: 1 });
    await expect(switchSide("customer", d)).resolves.toBe("blocked");
    expect(d.setSide).not.toHaveBeenCalled();
    expect(d.setRiderOnline).not.toHaveBeenCalled();
    expect(d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.activeJob);
  });

  it("a push tap cannot switch sides during an active job", async () => {
    const { d } = deps({ source: "push", activeJobs: 1 });
    await expect(switchSide("customer", d)).resolves.toBe("blocked");
    expect(d.setSide).not.toHaveBeenCalled();
    expect(d.replace).not.toHaveBeenCalled();
    expect(d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.activeJob);
  });

  it("a customer starting rider sign-up is sent to set a PIN first", async () => {
    expect(switchDecision({ to: "rider", canRide: false, online: false, activeJobs: 0 })).toBe("not_a_rider");

    const { d, calls } = deps({ canRide: false });
    await expect(switchSide("rider", d)).resolves.toBe("switched");
    expect(calls).toEqual(["startRider", "replace:/entry"]);
    expect(d.setSide).not.toHaveBeenCalled();

    // On the entry screen, entryRoute sends a customer who started "Become a rider" without an app lock to set a PIN.
    const state: EntryState = {
      side: "rider",
      rememberedSide: null,
      riderStart: true,
      authLoading: false,
      signedIn: true,
      profile: { kind: "step", name: false, consent: false },
      place: { loading: false, needsPlace: false },
      rider: { kind: "none" },
      riderNeedsLock: true,
      intent: null,
      settling: false,
    };
    expect(entryRoute(state)).toEqual({ kind: "go", href: "/(auth)/set-pin?mode=required" });
  });

  it("asks nothing and switches straight away when the rider is offline", async () => {
    const { d, calls } = deps({ online: false });
    await expect(switchSide("customer", d)).resolves.toBe("switched");
    expect(d.confirm).not.toHaveBeenCalled();
    expect(calls).toEqual(["setSide:customer", "replace:/entry"]);
  });

  it("keeps riding when the rider cancels going offline", async () => {
    const { d } = deps({ confirm: vi.fn(async () => false) });
    await expect(switchSide("customer", d)).resolves.toBe("cancelled");
    expect(d.setRiderOnline).not.toHaveBeenCalled();
    expect(d.setSide).not.toHaveBeenCalled();
    expect(d.replace).not.toHaveBeenCalled();
  });

  it("does not switch when going offline fails", async () => {
    const { d } = deps({ setRiderOnline: vi.fn(async () => ({ error: "No signal" })) });
    await expect(switchSide("customer", d)).resolves.toBe("blocked");
    expect(d.setSide).not.toHaveBeenCalled();
    expect(d.replace).not.toHaveBeenCalled();
    expect(d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.offlineFailed("No signal"));
  });

  it("does not switch when the rider's state can't be read", async () => {
    const noPresence = deps({
      fetchOwnRiderPresence: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    await expect(switchSide("customer", noPresence.d)).resolves.toBe("blocked");
    expect(noPresence.d.setSide).not.toHaveBeenCalled();
    expect(noPresence.d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.checkFailed);

    const noJobs = deps({ fetchActiveErrands: vi.fn(async () => ({ error: "offline" })) });
    await expect(switchSide("customer", noJobs.d)).resolves.toBe("blocked");
    expect(noJobs.d.setSide).not.toHaveBeenCalled();
    expect(noJobs.d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.checkFailed);
  });

  it("a rider switches to riding without any check", async () => {
    const { d, calls } = deps();
    await expect(switchSide("rider", d)).resolves.toBe("switched");
    expect(d.fetchOwnRiderPresence).not.toHaveBeenCalled();
    expect(d.fetchActiveErrands).not.toHaveBeenCalled();
    expect(calls).toEqual(["setSide:rider", "replace:/entry"]);
  });

  it("an account with no rider row goes back to ordering without any check", async () => {
    const { d, calls } = deps({ canRide: false });
    await expect(switchSide("customer", d)).resolves.toBe("switched");
    expect(d.fetchOwnRiderPresence).not.toHaveBeenCalled();
    expect(calls).toEqual(["setSide:customer", "replace:/entry"]);
  });

  it("an unreadable standing on the rider side still checks presence and jobs", async () => {
    const online = deps({ canRide: false, mayBeRider: true, online: true });
    await expect(switchSide("customer", online.d)).resolves.toBe("switched");
    expect(online.d.fetchOwnRiderPresence).toHaveBeenCalled();
    expect(online.d.fetchActiveErrands).toHaveBeenCalled();
    expect(online.calls).toEqual(["setRiderOnline:false", "setSide:customer", "replace:/entry"]);

    const busy = deps({ canRide: false, mayBeRider: true, activeJobs: 1 });
    await expect(switchSide("customer", busy.d)).resolves.toBe("blocked");
    expect(busy.d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.activeJob);

    const unreadable = deps({
      canRide: false,
      mayBeRider: true,
      fetchOwnRiderPresence: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    await expect(switchSide("customer", unreadable.d)).resolves.toBe("blocked");
    expect(unreadable.d.setSide).not.toHaveBeenCalled();
    expect(unreadable.d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.checkFailed);
  });

  it("re-checks jobs after going offline and stays riding if one was picked meanwhile", async () => {
    let reads = 0;
    const { d } = deps({
      fetchActiveErrands: vi.fn(async () => ({ errands: reads++ === 0 ? [] : [{}] })),
    });
    await expect(switchSide("customer", d)).resolves.toBe("blocked");
    expect(d.setRiderOnline).toHaveBeenCalledWith(expect.objectContaining({ online: false }));
    expect(d.fetchActiveErrands).toHaveBeenCalledTimes(2);
    expect(d.setSide).not.toHaveBeenCalled();
    expect(d.replace).not.toHaveBeenCalled();
    expect(d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.activeJob);
  });

  it("stays riding when the job re-check after going offline fails", async () => {
    let reads = 0;
    const { d } = deps({
      fetchActiveErrands: vi.fn(async () => (reads++ === 0 ? { errands: [] } : { error: "offline" })),
    });
    await expect(switchSide("customer", d)).resolves.toBe("blocked");
    expect(d.setSide).not.toHaveBeenCalled();
    expect(d.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.checkFailed);
  });

  it("a pending rider on review switches to ordering without a prompt and lands on the customer tabs", async () => {
    // Not approved: never online, no presence row, no jobs.
    const { d, calls } = deps({ fetchOwnRiderPresence: vi.fn(async () => null) });
    await expect(switchSide("customer", d)).resolves.toBe("switched");
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.setRiderOnline).not.toHaveBeenCalled();
    expect(calls).toEqual(["setSide:customer", "replace:/entry"]);

    const state: EntryState = {
      side: "customer",
      rememberedSide: "customer",
      riderStart: false,
      authLoading: false,
      signedIn: true,
      profile: { kind: "step", name: false, consent: false },
      place: { loading: false, needsPlace: false },
      rider: { kind: "step", step: "review", kycStatus: KycStatus.Pending },
      riderNeedsLock: false,
      intent: null,
      settling: false,
    };
    expect(entryRoute(state)).toEqual({ kind: "go", href: "/(customer)/(tabs)" });
  });

  it("switchDecision covers every case", () => {
    const base = { canRide: true, online: false, activeJobs: 0 };
    expect(switchDecision({ ...base, to: "rider" })).toBe("go");
    expect(switchDecision({ ...base, to: "customer" })).toBe("go");
    expect(switchDecision({ ...base, to: "customer", online: true })).toBe("confirm_offline");
    expect(switchDecision({ ...base, to: "customer", online: true, activeJobs: 2 })).toBe("blocked_active_job");
  });
});
