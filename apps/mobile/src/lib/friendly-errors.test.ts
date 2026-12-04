import { describe, expect, it } from "vitest";

import { friendlyError } from "./friendly-errors";

describe("friendlyError", () => {
  it("turns connection and sign-in failures into plain words", () => {
    expect(friendlyError("TypeError: Network request failed")).toMatch(/check your internet/i);
    expect(friendlyError("not authenticated")).toMatch(/signed out/i);
  });

  it("explains errand problems in terms of what to do next", () => {
    expect(friendlyError("rider already has an active errand")).toMatch(/pick another/i);
    expect(friendlyError("rider insufficient float for this job")).toMatch(/pick another/i);
    expect(friendlyError("rider insufficient credit for this job")).toMatch(/pick another/i);
    // Credit messages written for the rider (ADR-028) reach them as written.
    expect(friendlyError("Top up at least ₱200 of credit to go online.")).toBe(
      "Top up at least ₱200 of credit to go online.",
    );
    expect(friendlyError("Not enough credit for this job's commission. Top up, then accept.")).toMatch(/top up/i);
    expect(friendlyError("receipt required before settlement")).toMatch(/photo of the receipt/i);
    expect(friendlyError("cannot cancel errand in current status")).toMatch(/can't be cancelled/i);
    // The server's own sentence (20251204130000) reaches the customer as written.
    expect(
      friendlyError("Your rider has already started, so this errand can't be cancelled. Message your rider or contact Norte."),
    ).toMatch(/already started/i);
    expect(friendlyError("Choose a barangay from the list")).toMatch(/pick your barangay/i);
  });

  it("never shows database wording", () => {
    const out = friendlyError('duplicate key value violates unique constraint "errands_pkey"');
    expect(out).not.toMatch(/constraint|key|errands/i);
  });

  it("keeps sentences the server already writes for people", () => {
    expect(friendlyError("Your rider account must be approved first.")).toMatch(/approved first/);
    expect(friendlyError("Riders must be at least 18 years old.")).toBe("Riders must be at least 18 years old.");
  });

  it("passes the service fee check through (ADR-029)", () => {
    expect(friendlyError("Your budget changes the service fee. Check the fee again.")).toBe(
      "Your budget changes the service fee. Check the fee again.",
    );
  });

  it("passes proof-of-delivery and pin report messages through (ADR-031)", () => {
    for (const message of [
      "Take the drop-off photo before you collect payment.",
      "You already reported this pin. Norte will look into it.",
      "This errand has no store pin. Report the drop-off pin instead.",
      "The photo didn't upload. Please take it again.",
    ]) {
      expect(friendlyError(message)).toBe(message);
    }
  });

  it("uses the fallback for empty input", () => {
    expect(friendlyError("")).toMatch(/try again/i);
    expect(friendlyError(undefined, "We couldn't load your errands.")).toBe("We couldn't load your errands.");
  });
});
