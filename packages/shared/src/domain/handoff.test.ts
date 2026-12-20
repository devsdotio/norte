import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PHASE1_BOGO } from "../config/pilot-bogo";
import {
  canUseHandoffFallback,
  cleanHandoffCodeInput,
  cleanReceivedBy,
  customerDoorView,
  parseHandoffCodeMin,
  formatFallbackCountdown,
  HANDOFF_PROBLEM_KINDS,
  handoffFallbackOpensAt,
  handoffProblemLabel,
  handoffShareText,
  isValidHandoffCodeInput,
  parseHandoffError,
  secondsUntilHandoffFallback,
  tooFarMessage,
  wrongHandoffCodeMessage,
} from "./handoff";

const MIGRATION = readFileSync(
  new URL("../../../../supabase/migrations/20251228090000_handoff_code_and_arrival.sql", import.meta.url),
  "utf8",
);

describe("pilot numbers (ADR-050/051)", () => {
  it("match the migration", () => {
    expect(PHASE1_BOGO.dropoffArrivalMeters).toBe(200);
    expect(MIGRATION).toContain("if v_meters is not null and v_meters > 200");
    expect(PHASE1_BOGO.handoffFallbackWaitMinutes).toBe(5);
    expect(MIGRATION).toContain("p_row.arrived_dropoff_at > now() - interval '5 minutes'");
    expect(PHASE1_BOGO.handoffCodeMaxTries).toBe(5);
    expect(MIGRATION).toContain("locked_at = case when wrong_tries + 1 >= 5 then now() else null end");
  });

  it("review kinds match the table's check", () => {
    const check = /kind in \('left_with_someone', 'customer_absent', 'customer_refused'\)/.test(MIGRATION);
    expect(check).toBe(true);
    expect([...HANDOFF_PROBLEM_KINDS]).toEqual(["left_with_someone", "customer_absent", "customer_refused"]);
  });
});

describe("code input", () => {
  it("accepts exactly four digits", () => {
    expect(isValidHandoffCodeInput("0482")).toBe(true);
    expect(isValidHandoffCodeInput("482")).toBe(false);
    expect(isValidHandoffCodeInput("48210")).toBe(false);
    expect(isValidHandoffCodeInput("48a1")).toBe(false);
  });

  it("keeps digits only, at most four", () => {
    expect(cleanHandoffCodeInput(" 4-8 2 1 9")).toBe("4821");
    expect(cleanHandoffCodeInput("ab")).toBe("");
  });

  it("says how many tries are left", () => {
    expect(wrongHandoffCodeMessage(4, false)).toBe("Wrong code, 4 tries left.");
    expect(wrongHandoffCodeMessage(1, false)).toBe("Wrong code, 1 try left.");
    expect(wrongHandoffCodeMessage(0, true)).toContain("Can't get the code?");
  });
});

describe("fallback wait", () => {
  const arrived = "2026-12-20T10:00:00.000Z";

  it("opens five minutes after arrival", () => {
    expect(handoffFallbackOpensAt(arrived).toISOString()).toBe("2026-12-20T10:05:00.000Z");
    expect(secondsUntilHandoffFallback(arrived, new Date("2026-12-20T10:00:01.000Z"))).toBe(299);
    expect(canUseHandoffFallback(arrived, new Date("2026-12-20T10:04:59.500Z"))).toBe(false);
    expect(canUseHandoffFallback(arrived, new Date("2026-12-20T10:05:00.000Z"))).toBe(true);
  });

  it("waits the 5 minutes even once the code is locked (the server does too)", () => {
    expect(canUseHandoffFallback(arrived, new Date("2026-12-20T10:00:10.000Z"))).toBe(false);
    expect(MIGRATION).toContain("if p_row.arrived_dropoff_at > now() - interval '5 minutes' then");
  });

  it("is closed before arrival", () => {
    expect(secondsUntilHandoffFallback(null)).toBeNull();
    expect(canUseHandoffFallback(null)).toBe(false);
  });

  it("formats the countdown", () => {
    expect(formatFallbackCountdown(299)).toBe("4:59");
    expect(formatFallbackCountdown(5)).toBe("0:05");
    expect(formatFallbackCountdown(-3)).toBe("0:00");
  });
});

describe("customer door view", () => {
  it("shows the folded code row on the way to the door, only when the order has a code", () => {
    expect(customerDoorView("in_transit", null, true)).toBe("code_row");
    expect(customerDoorView("in_transit", null, false)).toBe("none");
    expect(customerDoorView("purchasing", null, true)).toBe("none");
  });

  it("shows the rider-is-here card on arrival, with or without a code", () => {
    expect(customerDoorView("in_transit", "2026-12-20T10:00:00Z", true)).toBe("at_door");
    expect(customerDoorView("in_transit", "2026-12-20T10:00:00Z", false)).toBe("at_door");
  });

  it("shows nothing before a rider takes it or once it ends", () => {
    expect(customerDoorView("awaiting_rider", null, true)).toBe("none");
    expect(customerDoorView("delivered", "2026-12-20T10:00:00Z", true)).toBe("none");
    expect(customerDoorView("cancelled", null, true)).toBe("none");
  });

  it("shares the code as one line", () => {
    expect(handoffShareText("4821")).toBe("Norte handoff code for your order: 4821");
  });
});

describe("server errors", () => {
  it("reads the coded errors", () => {
    expect(parseHandoffError("too_far:453")).toEqual({ kind: "too_far", meters: 453 });
    expect(parseHandoffError("fallback_not_yet:181")).toEqual({ kind: "fallback_not_yet", seconds: 181 });
    expect(parseHandoffError("handoff_code_required")).toEqual({ kind: "code_required" });
    expect(parseHandoffError("errand not found")).toBeNull();
    expect(parseHandoffError(undefined)).toBeNull();
  });

  it("says how far the rider is", () => {
    expect(tooFarMessage(453)).toBe("You're 450 m from the drop-off pin. Get within 200 m and try again.");
    expect(tooFarMessage(2350)).toContain("2.4 km");
  });
});

describe("fallback details", () => {
  it("needs who received the items, under 80 characters", () => {
    expect(cleanReceivedBy("  Guard Ramon ")).toBe("Guard Ramon");
    expect(cleanReceivedBy("   ")).toBeNull();
    expect(cleanReceivedBy("x".repeat(81))).toBeNull();
  });

  it("labels each review kind for ops", () => {
    expect(handoffProblemLabel("customer_absent")).toBe("Customer not here");
  });

  it("reads ops' amount from which an order needs the code (blank = never)", () => {
    expect(parseHandoffCodeMin("")).toEqual({ centavos: null });
    expect(parseHandoffCodeMin("  ")).toEqual({ centavos: null });
    expect(parseHandoffCodeMin("₱1,000")).toEqual({ centavos: 100000 });
    expect(parseHandoffCodeMin("0")).toHaveProperty("error");
    expect(parseHandoffCodeMin("12.50")).toHaveProperty("error");
    expect(parseHandoffCodeMin("abc")).toHaveProperty("error");
  });
});
