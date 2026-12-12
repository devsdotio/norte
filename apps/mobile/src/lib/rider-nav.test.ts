import { describe, expect, it, vi } from "vitest";

import { isRiderTab, tabMove } from "./rider-nav";

vi.mock("expo-router", () => ({ router: {} }));

describe("tabMove (F5.7)", () => {
  it("changes tab from inside the tabs, and goes back to them from a screen on top", () => {
    expect(tabMove(["(rider)", "(tabs)", "home"])).toBe("navigate");
    // Pushing here would mount a second set of tabs: two location watches and two alerts.
    expect(tabMove(["(rider)", "credit"])).toBe("dismissTo");
    expect(tabMove(["(customer)", "(tabs)", "account"])).toBe("dismissTo");
  });

  it("knows which push routes are tabs", () => {
    expect(isRiderTab("/(rider)/jobs")).toBe(true);
    expect(isRiderTab("/(rider)/credit")).toBe(false);
    expect(isRiderTab("/(rider)/gate")).toBe(false);
    expect(isRiderTab("/(customer)/(tabs)/activity")).toBe(false);
  });
});
