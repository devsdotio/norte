import { describe, expect, it, vi } from "vitest";

import { friendlyAdminError } from "./friendly-error";

const FALLBACK = "That didn't go through. Please try again.";

describe("friendlyAdminError — confirmed fare changes (F7.5, 20260105090000)", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const cases: [string, RegExp | string][] = [
    [
      "Write why you're changing the fare (at least 10 characters).",
      "Write why you're changing the fare, in at least 10 characters.",
    ],
    ["Keep the reason under 500 characters.", "Keep the reason under 500 characters."],
    ["Type the zone's name exactly to confirm.", /Type the zone's name exactly as shown/],
    [
      "The fare changed since you opened it. Reload and review again.",
      /changed since you opened it\. Start again from the latest fare/,
    ],
    ["This is the same as the current fare.", /same as the current fare\. Change at least one/],
    ["Zone not found.", /That zone no longer exists/],
  ];

  it.each(cases)("%s", (raw, expected) => {
    const message = friendlyAdminError(new Error(raw), FALLBACK);
    if (typeof expected === "string") expect(message).toBe(expected);
    else expect(message).toMatch(expected);
  });
});
