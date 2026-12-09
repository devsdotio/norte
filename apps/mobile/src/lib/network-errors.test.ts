import { quoteIsFresh } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { classifyNetworkError } from "./network-errors";

describe("classifyNetworkError", () => {
  it("classifies RN and web offline errors", () => {
    expect(classifyNetworkError(new TypeError("Network request failed"))).toBe("offline");
    expect(classifyNetworkError(new TypeError("Failed to fetch"))).toBe("offline");
  });

  it("classifies aborts as timeout", () => {
    const abort = new Error("The operation was aborted");
    abort.name = "AbortError";
    expect(classifyNetworkError(abort)).toBe("timeout");
    expect(classifyNetworkError(new Error("Request timed out"))).toBe("timeout");
    expect(classifyNetworkError(new Error("connection timeout"))).toBe("timeout");
  });

  it("classifies 5xx as server", () => {
    expect(classifyNetworkError({ status: 500 })).toBe("server");
    expect(classifyNetworkError({ status: 503 })).toBe("server");
    expect(classifyNetworkError({ code: "PGRST503" })).toBe("server");
    expect(classifyNetworkError({ code: "503" })).toBe("server");
    expect(classifyNetworkError({ status: 400 })).toBe("other");
    expect(classifyNetworkError(null)).toBe("other");
    expect(classifyNetworkError(new Error("rider not approved"))).toBe("other");
  });
});

describe("quote expiry", () => {
  const expiresAt = "2026-12-07T10:10:00.000Z";
  const at = (offsetMs: number) => new Date(Date.parse(expiresAt) + offsetMs);

  it("quoteIsFresh turns false 30 s before the quote expires", () => {
    // request.tsx re-quotes whenever quoteIsFresh is false; 30 s margin for the request to land.
    expect(quoteIsFresh(expiresAt, at(-31_000))).toBe(true);
    expect(quoteIsFresh(expiresAt, at(-29_000))).toBe(false);
    expect(quoteIsFresh(expiresAt, at(-1_000))).toBe(false);
    expect(quoteIsFresh(expiresAt, at(1_000))).toBe(false);
    expect(quoteIsFresh("not a date", at(-60_000))).toBe(false);
  });
});
