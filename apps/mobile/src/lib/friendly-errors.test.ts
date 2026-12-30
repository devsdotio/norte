import { describe, expect, it, vi } from "vitest";

import { friendlyError, orderPhotoError, riderAcceptError } from "./friendly-errors";

describe("friendlyError", () => {
  it("turns connection and sign-in failures into plain words", () => {
    expect(friendlyError("TypeError: Network request failed")).toMatch(/check your signal/i);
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

  it("explains the handoff code refusals (ADR-050)", () => {
    expect(friendlyError("handoff_code_required")).toBe("Enter the customer's handoff code first.");
    expect(friendlyError("fallback_not_yet:181")).toBe("Wait a few more minutes at the drop-off, then try again.");
  });

  it("explains a receipt above the budget (F6.5)", () => {
    expect(friendlyError("over_budget_needs_approval")).toBe(
      "This is more than the customer's budget. Ask them to approve the new total first.",
    );
    expect(friendlyError("That total is within the budget. Go ahead and buy.")).toBe(
      "That total is within the budget. Go ahead and buy.",
    );
  });

  it("explains a rider who gave a job back or went quiet (F5.2)", () => {
    expect(friendlyError("rider location is out of date")).toBe(
      "That rider hasn't been active for a while. Please pick another one.",
    );
    expect(friendlyError("This rider gave this errand back. Pick another one.")).toBe(
      "This rider gave this errand back. Pick another one.",
    );
    expect(friendlyError("This job can't be given back now. Contact Norte.")).toBe(
      "This job can't be given back now. Contact Norte.",
    );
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

  it("shows the new-customer limit and on-hold refusals as written, in production builds too (F1.2)", async () => {
    const messages = [
      "New customers can order up to ₱300 of items with cash on delivery until 2 errands are delivered. Choose 'I'll pay the store myself' to order more.",
      "New customers can order up to ₱1,500.50 of items with cash on delivery until 1 errand is delivered. Choose 'I'll pay the store myself' to order more.",
      "Your account is on hold. Contact Norte support.",
    ];
    for (const message of messages) {
      expect(friendlyError(message)).toBe(message);
    }
    // A release build (no __DEV__) hides unrecognised text; these must still get through.
    vi.resetModules();
    vi.stubGlobal("__DEV__", false);
    try {
      const prod = await import("./friendly-errors");
      expect(prod.friendlyError("some_internal_error()")).toBe("Something didn't go through. Please try again.");
      for (const message of messages) {
        expect(prod.friendlyError(message)).toBe(message);
      }
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("friendlyError shows the no-connection sentence in production builds", async () => {
    const sentence = "No connection. Check your signal and try again.";
    vi.resetModules();
    vi.stubGlobal("__DEV__", false);
    try {
      const prod = await import("./friendly-errors");
      expect(prod.friendlyError("TypeError: Network request failed")).toBe(sentence);
      expect(prod.friendlyError("Failed to fetch")).toBe(sentence);
      expect(prod.friendlyError("Request timed out")).toBe(sentence);
      expect(prod.friendlyError(sentence)).toBe(sentence);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("uses the fallback for empty input", () => {
    expect(friendlyError("")).toMatch(/try again/i);
    expect(friendlyError(undefined, "We couldn't load your errands.")).toBe("We couldn't load your errands.");
  });

  it("explains the rating refusals (F7.3)", () => {
    expect(friendlyError("already rated")).toBe("You've already rated this errand. Thanks!");
    expect(friendlyError("rating window closed")).toBe("Ratings close 7 days after delivery.");
    expect(friendlyError("only delivered errands can be rated")).toBe("You can rate once the errand is delivered.");
    expect(friendlyError("comment too long")).toBe("Keep the note under 280 characters.");
  });

  it("explains the suki refusals (F9.5)", () => {
    expect(friendlyError("suki needs 3 errands together")).toBe("You can save a rider as suki after 3 errands together.");
    expect(friendlyError("suki list is full")).toBe("You already have 10 suki riders. Remove one to add another.");
  });
});

describe("friendlyError — Pay with GCash (F6.3)", () => {
  const passThrough = [
    "Enter an amount.",
    "Your payment is still being set up. Try again in a few seconds.",
    "That payment has ended. Tap Pay online to start again.",
    "Online payment isn't answering. Try again in a minute.",
    "Something went wrong starting your payment. Try again.",
    "GCash reference top-ups are off. Pay online instead.",
    "Paying online is off. Ask Norte, or send a GCash reference instead.",
    "Top up at least ₱100.",
    "Top up at most ₱5,000 at a time.",
  ];
  for (const message of passThrough) {
    it(`passes "${message}" through`, () => {
      expect(friendlyError(message)).toBe(message);
    });
  }

  it("maps a cancel for a top-up that isn't the rider's", () => {
    expect(friendlyError("top-up not found")).toBe("We couldn't find that top-up. Pull down to refresh.");
  });

  it("maps a second open payment before the generic database rule", () => {
    expect(
      friendlyError('duplicate key value violates unique constraint "rider_credit_topups_one_open_online"'),
    ).toMatch(/GCash payment open/);
  });

  it("maps the function's setup and sign-in errors", () => {
    expect(friendlyError("not configured")).toMatch(/isn't ready yet/);
    expect(friendlyError("Unauthorized.")).toMatch(/signed out/i);
  });

  it("explains a write refused because the account was deleted (F1.15)", () => {
    expect(friendlyError("This account was deleted.", "fallback")).toBe(
      "This account was deleted. Sign up again to use Norte.",
    );
  });

  it("explains a photo removed after the retention period (F7.7)", () => {
    expect(friendlyError("Object not found", "fallback")).toBe("This photo is no longer available.");
    expect(orderPhotoError("Object not found")).toMatch(/kept for 90 days/);
    expect(orderPhotoError("Not authenticated")).toBe(friendlyError("Not authenticated"));
  });
});

describe("riderAcceptError", () => {
  it("tells the rider what to do, never to pick another rider", () => {
    for (const token of [
      "insufficient float to accept",
      "rider insufficient float for this job",
      "rider insufficient credit for this job",
      "rider not online",
      "rider location is out of date",
      "rider is outside this errand zone",
      "rider does not accept pabili",
      "rider already has an active errand",
      "confirm window expired",
      "errand not awaiting confirm",
      "This rider gave this errand back.",
    ]) {
      expect(riderAcceptError(token)).toMatch(/\byou\b|\byour\b|\bthis request\b|go online/i);
      expect(riderAcceptError(token)).not.toMatch(/pick another|that rider|this rider|send the request/i);
    }
    expect(riderAcceptError("insufficient float to accept")).toMatch(/cash on hand/i);
  });

  it("leaves everything else to friendlyError", () => {
    expect(riderAcceptError("This errand was already taken.")).toBe("This errand was already taken.");
    expect(riderAcceptError("Network request failed")).toBe(friendlyError("Network request failed"));
  });
});
