import { describe, expect, it, vi } from "vitest";

import { friendlyAdminError } from "./friendly-error";

const FALLBACK = "That didn't go through. Please try again.";

describe("friendlyAdminError", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  it("explains missing rows in terms of refreshing", () => {
    expect(friendlyAdminError(new Error("errand not found"), FALLBACK)).toMatch(/couldn't find that errand/i);
    expect(friendlyAdminError(new Error("case not found"), FALLBACK)).toMatch(/couldn't find that case/i);
    expect(friendlyAdminError(new Error("rider not found"), FALLBACK)).toMatch(/couldn't find that rider/i);
  });

  it("only warns when a migration isn't applied yet", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(console.error).mockClear();
    const missing = "Could not find the function public.admin_finance_months(p_month) in the schema cache";
    expect(friendlyAdminError(new Error(missing), FALLBACK)).toMatch(/isn't switched on yet/i);
    expect(warn).toHaveBeenCalledWith("[admin]", missing);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("turns missing admin rights into plain words", () => {
    expect(friendlyAdminError(new Error("admin required"), FALLBACK)).toMatch(/admin access/i);
  });

  it("passes through the sentences our cancel and settle RPCs write", () => {
    for (const message of [
      "Give a reason of at least 10 characters.",
      "You cannot cancel an errand you are part of.",
      "This errand is already delivered, so it can't be cancelled.",
      "Choose what happened to the goods.",
      "Enter how much the rider was paid back.",
      "This case is already settled. Refresh the page to see the latest.",
    ]) {
      expect(friendlyAdminError(new Error(message), FALLBACK)).toBe(message);
    }
  });

  it("passes the credit RPCs' own sentences through (ADR-028)", () => {
    for (const message of [
      "Give the rider a reason of at least 10 characters.",
      "This top-up was already reviewed. Refresh the page to see the latest.",
      "That would take the rider's credit below zero.",
      "Adjust at most ₱10,000 at a time.",
      "Enter the GCash number as 11 digits starting with 09.",
    ]) {
      expect(friendlyAdminError(new Error(message), FALLBACK)).toBe(message);
    }
    expect(friendlyAdminError(new Error("top-up not found"), FALLBACK)).toMatch(/couldn't find that top-up/);
  });

  it("explains the manual verified amount and PayMongo top-ups (F6.3)", () => {
    const mismatch = "That doesn't match the rider's amount. Reject it with a reason, or ask the rider.";
    expect(friendlyAdminError(new Error(mismatch), FALLBACK)).toBe(mismatch);
    expect(friendlyAdminError(new Error("Online top-ups are added automatically."), FALLBACK)).toMatch(
      /added automatically when PayMongo confirms/,
    );
    expect(friendlyAdminError(new Error("Set the payment expiry between 10 and 1,440 minutes."), FALLBACK)).toBe(
      "Set the payment expiry between 10 and 1,440 minutes.",
    );
  });

  it("explains a report that can't be reviewed (F5.5)", () => {
    expect(friendlyAdminError(new Error("report not found"), FALLBACK)).toMatch(/couldn't find that report/);
    for (const message of [
      "You cannot review an errand you are part of.",
      "This report is already reviewed. Refresh the page to see the latest.",
    ]) {
      expect(friendlyAdminError(new Error(message), FALLBACK)).toBe(message);
    }
  });

  it("hides technical messages behind the fallback", () => {
    expect(friendlyAdminError(new Error("release_errand_float_on_cancel: errand is already cancelled"), FALLBACK)).toBe(
      FALLBACK,
    );
    expect(friendlyAdminError(new Error(""), FALLBACK)).toBe(FALLBACK);
  });
});

describe("friendlyAdminError for the store directory (F2.7)", () => {
  it("explains a store that is gone and passes the RPCs' own sentences through", () => {
    expect(friendlyAdminError(new Error("store not found"), FALLBACK)).toMatch(/couldn't find that store/);
    for (const message of [
      "That pin is outside every service zone.",
      "This store was merged into another one. Edit that one instead.",
      "Merge into a listed store.",
      "Both stores must be in the same zone.",
    ]) {
      expect(friendlyAdminError(new Error(message), FALLBACK)).toBe(message);
    }
  });
});
