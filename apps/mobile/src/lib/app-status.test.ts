import { EMPTY_APP_STATUS } from "@norte/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// App status (design 2026-12-29): the app asks the admin route for the minimum version and notice; any failure
// answers "nothing to show" so a broken status source never blocks anyone.
const mode = vi.hoisted(() => ({ proto: false }));
vi.mock("@/prototype/mode", () => ({
  get PROTOTYPE_MODE() {
    return mode.proto;
  },
}));

const { APP_STATUS_URL, fetchAppStatus, insetsUnderBanner, resetAppStatusCache } = await import("./app-status");

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const STATUS = { minAppVersion: "0.1.0", notice: { level: "outage", message: "Norte is down." } };

describe("fetchAppStatus", () => {
  beforeEach(() => {
    mode.proto = false;
    resetAppStatusCache();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the parsed status", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(STATUS));
    expect(await fetchAppStatus(fetchImpl as unknown as typeof fetch, () => 0)).toEqual({
      minAppVersion: "0.1.0",
      notice: { level: "outage", message: "Norte is down.", riderMessage: null },
    });
    expect(fetchImpl).toHaveBeenCalledWith(APP_STATUS_URL, expect.objectContaining({ signal: expect.anything() }));
  });

  it("answers no status when the response isn't JSON or times out", async () => {
    const cases: (() => Promise<Response>)[] = [
      async () => new Response("<html>oops</html>", { status: 200, headers: { "content-type": "text/html" } }),
      async () => jsonResponse(STATUS, 404),
      async () => {
        throw new TypeError("Network request failed");
      },
    ];
    for (const impl of cases) {
      resetAppStatusCache();
      expect(await fetchAppStatus(impl as unknown as typeof fetch, () => 0)).toEqual(EMPTY_APP_STATUS);
    }

    vi.useFakeTimers();
    resetAppStatusCache();
    const hanging = fetchAppStatus((() => new Promise<Response>(() => {})) as unknown as typeof fetch, () => 0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await hanging).toEqual(EMPTY_APP_STATUS);
  });

  it("asks at most once a minute", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(STATUS));
    const f = fetchImpl as unknown as typeof fetch;
    await fetchAppStatus(f, () => 0);
    await fetchAppStatus(f, () => 30_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await fetchAppStatus(f, () => 61_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("asks nothing in prototype mode", async () => {
    mode.proto = true;
    const fetchImpl = vi.fn(async () => jsonResponse(STATUS));
    expect(await fetchAppStatus(fetchImpl as unknown as typeof fetch, () => 0)).toEqual(EMPTY_APP_STATUS);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("insetsUnderBanner", () => {
  const insets = { top: 32, right: 0, bottom: 24, left: 0 };

  it("takes the status bar off the screens below a banner, since the banner already covers it", () => {
    expect(insetsUnderBanner(insets, true)).toEqual({ top: 0, right: 0, bottom: 24, left: 0 });
  });

  it("leaves the insets alone when there is no banner", () => {
    expect(insetsUnderBanner(insets, false)).toBe(insets);
  });
});
