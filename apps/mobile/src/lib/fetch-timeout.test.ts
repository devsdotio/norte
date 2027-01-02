import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchWithTimeout, REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } from "./fetch-timeout";
import { classifyNetworkError } from "./network-errors";

const hanging = () =>
  vi.fn(
    (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
  );

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("fetchWithTimeout", () => {
  it("gives up on a dead connection with a timeout error", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", hanging());
    const result = fetchWithTimeout("https://x.supabase.co/rest/v1/rpc/a").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(classifyNetworkError(await result)).toBe("timeout");
  });

  it("waits longer for uploads", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", hanging());
    let settled = false;
    const result = fetchWithTimeout("https://x.supabase.co/storage/v1/object/a").catch(() => (settled = true));
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS);
    await result;
    expect(settled).toBe(true);
  });

  it("keeps the caller's own abort an abort", async () => {
    vi.stubGlobal("fetch", hanging());
    const caller = new AbortController();
    const result = fetchWithTimeout("https://x.supabase.co/rest/v1/a", { signal: caller.signal }).catch((e: unknown) => e);
    caller.abort();
    expect(((await result) as Error).name).toBe("AbortError");
  });
});
