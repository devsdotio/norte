import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ErrandStatus } from "./enums";
import {
  CHAT_REPORT_REASONS,
  ERRAND_CHAT,
  chatPreview,
  chatReportReasonLabel,
  checkMessage,
  isChatOpen,
  isChatReportReason,
  quickReplies,
} from "./errand-chat";

const SQL = readFileSync(
  join(__dirname, "../../../../supabase/migrations/20251212090000_errand_chat.sql"),
  "utf8",
);

describe("isChatOpen (F5.5, ADR-038)", () => {
  it("opens when the rider accepts and closes when the errand ends", () => {
    for (const s of [ErrandStatus.Confirmed, ErrandStatus.Purchasing, ErrandStatus.PickingUp, ErrandStatus.InTransit, ErrandStatus.Disputed]) {
      expect(isChatOpen(s), s).toBe(true);
    }
    for (const s of [ErrandStatus.Draft, ErrandStatus.AwaitingRider, ErrandStatus.AwaitingConfirm, ErrandStatus.Delivered, ErrandStatus.Cancelled]) {
      expect(isChatOpen(s), s).toBe(false);
    }
  });

  it("matches the server's list", () => {
    const list = /errand_chat_is_open\(p_status text\)[\s\S]*?p_status in \(([^)]*)\)/.exec(SQL)?.[1] ?? "";
    const server = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!).sort();
    expect(server).toEqual(Object.values(ErrandStatus).filter(isChatOpen).sort());
  });
});

describe("checkMessage", () => {
  it("trims the text", () => {
    expect(checkMessage("  hello \n", false)).toEqual({ text: "hello" });
  });

  it("needs text or a photo", () => {
    expect(checkMessage("   ", false)).toHaveProperty("error");
    expect(checkMessage("   ", true)).toEqual({ text: null });
  });

  it("allows exactly 1,000 characters, counting an emoji as one", () => {
    expect(checkMessage("a".repeat(ERRAND_CHAT.maxChars), false)).toHaveProperty("text");
    expect(checkMessage("😀".repeat(ERRAND_CHAT.maxChars), false)).toHaveProperty("text");
    expect(checkMessage("a".repeat(ERRAND_CHAT.maxChars + 1), false)).toHaveProperty("error");
  });
});

describe("quick replies", () => {
  it("gives the rider the agreed out-of-stock question first", () => {
    expect(quickReplies("rider")[0]!.text).toBe("Wala dito ang ___. Palitan, skip, o ibang tindahan?");
  });

  it("fits every reply in a message", () => {
    for (const side of ["rider", "customer"] as const) {
      for (const reply of quickReplies(side)) expect(checkMessage(reply.text, false)).toEqual({ text: reply.text });
    }
  });
});

describe("reports", () => {
  it("has a label for every reason, and the server's reasons", () => {
    expect(Object.keys(chatReportReasonLabel).sort()).toEqual([...CHAT_REPORT_REASONS].sort());
    const list = /reason text not null check \(reason in \(([^)]*)\)/.exec(SQL)?.[1] ?? "";
    expect([...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()).toEqual([...CHAT_REPORT_REASONS].sort());
    expect(isChatReportReason("scam")).toBe(true);
    expect(isChatReportReason("spam")).toBe(false);
  });
});

describe("chatPreview", () => {
  it("says who wrote last, and names a photo", () => {
    expect(chatPreview(null)).toBe("No messages yet. Say hello.");
    expect(chatPreview({ body: "On my\nway", hasPhoto: false, mine: false })).toBe("On my way");
    expect(chatPreview({ body: "Okay po.", hasPhoto: false, mine: true })).toBe("You: Okay po.");
    expect(chatPreview({ body: null, hasPhoto: true, mine: true })).toBe("You: Photo");
    expect(chatPreview({ body: "This one?", hasPhoto: true, mine: false })).toBe("This one?");
  });
});
