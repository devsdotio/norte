import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLOSE_GRACE_MS, subscribeLive, type LiveEvent } from "./live-updates";

type Handler = (msg: { payload: unknown }) => void;
const state = vi.hoisted(() => ({
  channels: [] as { topic: string; opts: unknown; handlers: Record<string, Handler>; status?: (s: string) => void }[],
  removed: [] as string[],
  userId: "u1" as string | null,
}));

vi.mock("./supabase", () => {
  const supabase = {
    auth: {
      getSession: async () => ({
        data: { session: state.userId ? { user: { id: state.userId }, access_token: "t" } : null },
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    realtime: { setAuth: async () => {} },
    getChannels: () => state.channels.map((c) => ({ topic: `realtime:${c.topic}` })),
    channel(topic: string, opts: unknown) {
      const entry = { topic, opts, handlers: {} as Record<string, Handler>, status: undefined as ((s: string) => void) | undefined };
      state.channels.push(entry);
      const api = {
        topic: `realtime:${topic}`,
        on(_type: string, filter: { event: string }, handler: Handler) {
          entry.handlers[filter.event] = handler;
          return api;
        },
        subscribe(cb: (s: string) => void) {
          entry.status = cb;
          return api;
        },
      };
      return api;
    },
    async removeChannel(ch: { topic: string }) {
      state.removed.push(ch.topic);
      state.channels = state.channels.filter((c) => `realtime:${c.topic}` !== ch.topic);
      return "ok";
    },
  };
  return { supabase };
});

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers();
  state.channels = [];
  state.removed = [];
  state.userId = "u1";
});
afterEach(async () => {
  vi.runAllTimers();
  await flush();
  vi.useRealTimers();
});

describe("subscribeLive (ADR-067)", () => {
  it("joins one private channel on the user's own topic, shared by every screen", async () => {
    const a: LiveEvent[] = [];
    const b: LiveEvent[] = [];
    const stopA = subscribeLive((e) => a.push(e));
    const stopB = subscribeLive((e) => b.push(e));
    await flush();
    expect(state.channels).toHaveLength(1);
    expect(state.channels[0]?.topic).toBe("user:u1");
    expect(state.channels[0]?.opts).toEqual({ config: { private: true } });

    state.channels[0]?.handlers.errand?.({ payload: { errand_id: "e1" } });
    expect(a).toEqual([{ kind: "errand", errandId: "e1" }]);
    expect(b).toEqual([{ kind: "errand", errandId: "e1" }]);
    stopA();
    stopB();
  });

  it("tells every screen to reload once it has joined", async () => {
    const got: LiveEvent[] = [];
    const stop = subscribeLive((e) => got.push(e));
    await flush();
    state.channels[0]?.status?.("SUBSCRIBED");
    expect(got).toEqual([{ kind: "resync" }]);
    stop();
  });

  it("keeps the channel when a screen is swapped for another within the grace period", async () => {
    const stop1 = subscribeLive(() => {});
    await flush();
    stop1();
    vi.advanceTimersByTime(CLOSE_GRACE_MS - 1);
    const stop2 = subscribeLive(() => {});
    await flush();
    vi.advanceTimersByTime(CLOSE_GRACE_MS * 2);
    await flush();
    expect(state.removed).toEqual([]);
    expect(state.channels).toHaveLength(1);
    stop2();
  });

  it("leaves the channel after the last screen has gone for the grace period", async () => {
    const stop = subscribeLive(() => {});
    await flush();
    stop();
    vi.advanceTimersByTime(CLOSE_GRACE_MS);
    await flush();
    expect(state.removed).toEqual(["realtime:user:u1"]);
    expect(state.channels).toHaveLength(0);
  });

  it("joins nothing while nobody is signed in", async () => {
    state.userId = null;
    const stop = subscribeLive(() => {});
    await flush();
    expect(state.channels).toHaveLength(0);
    stop();
  });
});
