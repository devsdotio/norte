import { describe, expect, it, vi } from "vitest";

import { friendlyAdminError } from "./friendly-error";

const FALLBACK = "That didn't go through. Please try again.";

describe("friendlyAdminError — passenger rides (F4.1/F4.5, 20260120090000, 20260121090000)", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  // What the ride RPCs raise, and what ops read.
  const cases: [string, RegExp | string][] = [
    ["base_fee_centavos must be a whole number from 0 to 1,000,000.", /Some fare values are out of range/],
    ["Permit not found.", /couldn't find that permit/],
    ["Set a commission from 0% to 30%.", "Set a commission from 0% to 30%."],
    ["Set a discount from 0% to 100%.", "Set a discount from 0% to 100%."],
    [
      "Motorcycle rides need platform authorisation for this zone before they can be switched on.",
      "Motorcycle rides need platform authorisation for this zone before they can be switched on.",
    ],
    [
      "Set the motorcycle fare for this zone before switching it on.",
      "Set the motorcycle fare for this zone before switching it on.",
    ],
    ["A motorcycle fare is per ride, not per passenger.", "A motorcycle fare is per ride, not per passenger."],
    [
      "Name the ordinance or circular, in 200 characters or fewer.",
      "Name the ordinance or circular, in 200 characters or fewer.",
    ],
    ["Give the rider a reason of at least 10 characters.", "Give the rider a reason of at least 10 characters."],
    [
      "This permit changed since you opened it. Reload the queue.",
      "This permit changed since you opened it. Reload the queue.",
    ],
    [
      "This permit changed since you opened it. Reload and check it again.",
      "This permit changed since you opened it. Reload and check it again.",
    ],
    ["Enter the date this permit expires.", "Enter the date this permit expires."],
    [
      "This permit has already expired. Reject it and ask for a current one.",
      "This permit has already expired. Reject it and ask for a current one.",
    ],
    [
      'new row for relation "zone_ride_fare_config" violates check constraint "zone_ride_fare_config_included_meters_check"',
      /Some details don't look right/,
    ],
  ];

  it.each(cases)("%s", (raw, expected) => {
    const text = friendlyAdminError(new Error(raw), FALLBACK);
    if (typeof expected === "string") expect(text).toBe(expected);
    else expect(text).toMatch(expected);
  });
});
