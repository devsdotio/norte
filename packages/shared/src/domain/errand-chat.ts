/**
 * In-errand chat (F5.5, ADR-038). The server enforces these in `20251212090000_errand_chat.sql`
 * (`errand_chat_is_open`, `send_errand_message`, `report_errand_message`); the app uses them to say so first.
 */
import type { AppSide } from "./app-side";
import { ErrandStatus } from "./enums";

export const ERRAND_CHAT = {
  maxChars: 1000,
  pageSize: 30,
  maxPerMinute: 20,
  reportNoteMaxChars: 300,
} as const;

const OPEN_STATUSES: readonly string[] = [
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
  ErrandStatus.Disputed,
];

/** From the rider's accept until the errand is delivered or cancelled. */
export function isChatOpen(status: string): boolean {
  return OPEN_STATUSES.includes(status);
}

/** Text as it will be sent, or why it can't be. A photo can go without text. */
export function checkMessage(text: string, hasPhoto: boolean): { text: string | null; error?: undefined } | { error: string } {
  const trimmed = text.trim();
  // Counted like Postgres does (characters, not UTF-16 units), so an emoji is one.
  if ([...trimmed].length > ERRAND_CHAT.maxChars) return { error: "Keep the message under 1,000 characters." };
  if (!trimmed && !hasPhoto) return { error: "Write a message or take a photo first." };
  return { text: trimmed || null };
}

/** A short message someone can send with little typing. `blank` marks a part to fill in before sending. */
export type QuickReply = { label: string; text: string };

/** The part of a quick reply the person fills in. */
export const QUICK_REPLY_BLANK = "___";

const QUICK_REPLIES: Record<AppSide, readonly QuickReply[]> = {
  rider: [
    // The agreed wording for an item the store doesn't have (ADR-038).
    { label: "Wala dito ang…", text: `Wala dito ang ${QUICK_REPLY_BLANK}. Palitan, skip, o ibang tindahan?` },
    { label: "On my way", text: "On my way na po." },
    { label: "I'm here", text: "Nandito na po ako." },
    { label: "Running late", text: "Medyo matatagalan po ako. Pasensya na." },
  ],
  customer: [
    { label: "Okay", text: "Okay po." },
    { label: "Palitan", text: `Palitan po ng ${QUICK_REPLY_BLANK}.` },
    { label: "Skip it", text: "Skip na lang po." },
    { label: "Coming out", text: "Palabas na po ako." },
  ],
};

export function quickReplies(side: AppSide): readonly QuickReply[] {
  return QUICK_REPLIES[side];
}

/** Must match the `errand_message_reports.reason` check constraint. */
export const CHAT_REPORT_REASONS = ["harassment", "scam", "inappropriate", "other"] as const;
export type ChatReportReason = (typeof CHAT_REPORT_REASONS)[number];

export const chatReportReasonLabel: Record<ChatReportReason, string> = {
  harassment: "Rude or threatening",
  scam: "Asking for money or a scam",
  inappropriate: "Not appropriate",
  other: "Something else",
};

export function isChatReportReason(value: unknown): value is ChatReportReason {
  return typeof value === "string" && (CHAT_REPORT_REASONS as readonly string[]).includes(value);
}

/** The line under a thread's name in the Messages list. */
export function chatPreview(last: { body: string | null; hasPhoto: boolean; mine: boolean } | null): string {
  if (!last) return "No messages yet. Say hello.";
  const text = last.body?.replace(/\s+/g, " ").trim() || (last.hasPhoto ? "Photo" : "");
  return last.mine ? `You: ${text}` : text;
}
