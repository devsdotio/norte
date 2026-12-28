import { describe, expect, it, vi } from "vitest";

import { friendlyAdminError } from "./friendly-error";

const FALLBACK = "That didn't go through. Please try again.";

describe("friendlyAdminError — PayMongo reviews and reconciliation (F6.3, 20260104100000)", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const cases: [string, RegExp | string][] = [
    ["Choose to add the credit or close it without credit.", "Choose to add the credit or close it without credit."],
    ["Write a note of at least 10 characters.", "Write a note of at least 10 characters."],
    ["Keep the note under 500 characters.", "Keep the note under 500 characters."],
    ["You cannot review your own top-up.", /Ask another admin/],
    [
      "This top-up isn't waiting for review. Refresh the page to see the latest.",
      "This top-up isn't waiting for review. Refresh the page to see the latest.",
    ],
    [
      "There is no paid amount to add. Close it without credit instead.",
      "There is no paid amount to add. Close it without credit instead.",
    ],
    [
      "This payment can't be credited as it is. Close it with a note and adjust the rider's credit by hand.",
      /Close it with a note, then adjust the rider's credit on the Riders page/,
    ],
    ["This item was already resolved. Refresh the page to see the latest.", /finding was already resolved/],
    ["We couldn't find that item. Refresh the page to see the latest.", /couldn't find that finding/],
  ];

  it.each(cases)("%s", (raw, expected) => {
    const message = friendlyAdminError(new Error(raw), FALLBACK);
    if (typeof expected === "string") expect(message).toBe(expected);
    else expect(message).toMatch(expected);
  });
});
