import { describe, expect, it, vi } from "vitest";

import { errandIdOf, userTopic } from "./live-updates";
import { errandEventMatches } from "./use-live-errands";
import { messageEventMatches } from "./use-live-messages";

vi.mock("react-native", () => ({ AppState: { addEventListener: vi.fn(), currentState: "active" } }));
vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));
vi.mock("@/prototype/chat", () => ({ onPrototypeChat: vi.fn() }));

const E1 = "54c50151-beed-4b0e-b701-10621cbb523a";
const E2 = "0b1e6d0e-2b6f-4a6f-9d55-1d7f1f3c9a11";

describe("live updates topic and payload (ADR-067)", () => {
  it("is one private topic per user", () => {
    expect(userTopic("u1")).toBe("user:u1");
  });

  it("reads the errand id and nothing else", () => {
    expect(errandIdOf({ errand_id: E1, id: "message-id" })).toBe(E1);
    expect(errandIdOf({})).toBeNull();
    expect(errandIdOf(null)).toBeNull();
    expect(errandIdOf({ errand_id: 5 })).toBeNull();
  });
});

describe("errandEventMatches", () => {
  it("one errand's screen reacts only to that errand", () => {
    expect(errandEventMatches({ errandId: E1 }, { kind: "errand", errandId: E1 })).toBe(true);
    expect(errandEventMatches({ errandId: E1 }, { kind: "errand", errandId: E2 })).toBe(false);
  });

  it("a customer's or rider's list reacts to any of their errands", () => {
    expect(errandEventMatches({ customerId: "c" }, { kind: "errand", errandId: E2 })).toBe(true);
    expect(errandEventMatches({ riderId: "r" }, { kind: "errand", errandId: null })).toBe(true);
  });

  it("ignores chat messages", () => {
    expect(errandEventMatches({ riderId: "r" }, { kind: "message", errandId: E1 })).toBe(false);
  });

  it("always reloads after a reconnect", () => {
    expect(errandEventMatches({ errandId: E1 }, { kind: "resync" })).toBe(true);
  });
});

describe("messageEventMatches", () => {
  it("a thread reacts to its own messages and its errand's changes", () => {
    expect(messageEventMatches({ errandId: E1 }, { kind: "message", errandId: E1 })).toBe(true);
    expect(messageEventMatches({ errandId: E1 }, { kind: "errand", errandId: E1 })).toBe(true);
    expect(messageEventMatches({ errandId: E1 }, { kind: "message", errandId: E2 })).toBe(false);
  });

  it("the unread count reacts to any message, not to errand changes", () => {
    expect(messageEventMatches({ recipientId: "u" }, { kind: "message", errandId: E2 })).toBe(true);
    expect(messageEventMatches({ recipientId: "u" }, { kind: "errand", errandId: E2 })).toBe(false);
  });

  it("always reloads after a reconnect", () => {
    expect(messageEventMatches({ recipientId: "u" }, { kind: "resync" })).toBe(true);
  });
});
