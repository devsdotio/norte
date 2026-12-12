import { ERRAND_CHAT } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { chatRouteAction, enterChat, onPushArrived, openChatErrandId, pushArrived } from "../../lib/open-chat";
import type { ChatMessage } from "@/lib/errand-chat";

import { chatItems, dayLabel, lastSeen, mergeMessages, newestUnread, stillSending, type Outgoing } from "./chat-state";

const msg = (id: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  errandId: "e1",
  clientId: `c${id}`,
  mine: false,
  body: `text ${id}`,
  photoPath: null,
  createdAt: "2025-12-12T02:00:00Z",
  readAt: null,
  ...over,
});
const out = (clientId: string, error: string | null = null): Outgoing => ({
  clientId,
  text: clientId,
  photo: null,
  createdAt: "2025-12-12T02:00:00Z",
  error,
});
const ids = (list: ChatMessage[]) => list.map((m) => m.id);

describe("mergeMessages", () => {
  it("keeps newest first, without repeats", () => {
    expect(ids(mergeMessages([msg(3), msg(2)], [msg(4), msg(3)]))).toEqual([4, 3, 2]);
    expect(ids(mergeMessages([msg(3), msg(2)], [msg(1)]))).toEqual([3, 2, 1]);
  });

  it("takes the fresh copy, which may have been read", () => {
    const merged = mergeMessages([msg(1, { mine: true })], [msg(1, { mine: true, readAt: "2025-12-12T02:01:00Z" })]);
    expect(merged[0]!.readAt).not.toBeNull();
  });

  it("drops older messages rather than hide a hole", () => {
    const page = Array.from({ length: ERRAND_CHAT.pageSize }, (_, i) => msg(100 - i));
    expect(ids(mergeMessages([msg(5), msg(4)], page))).toEqual(ids(page));
    // A full page that reaches what was shown joins up.
    expect(mergeMessages([msg(71), msg(70)], page)).toHaveLength(ERRAND_CHAT.pageSize + 1);
  });
});

describe("unsent messages", () => {
  it("go away once the server has them", () => {
    const sent = [out("a"), out("b", "No connection")];
    expect(stillSending(sent, [msg(1, { mine: true, clientId: "a" })]).map((o) => o.clientId)).toEqual(["b"]);
  });

  it("are not matched with the other person's messages", () => {
    expect(stillSending([out("a")], [msg(1, { clientId: "a" })])).toHaveLength(1);
  });

  it("sit below everything else, newest last, and keep their key when confirmed", () => {
    const before = chatItems([msg(1)], [out("a"), out("b")], new Date("2025-12-12T03:00:00Z"));
    expect(before.map((i) => i.key)).toEqual(["b", "a", "m1", "day-2025-12-12"]);
    const after = chatItems([msg(2, { mine: true, clientId: "a" }), msg(1)], [out("a"), out("b")], new Date("2025-12-12T03:00:00Z"));
    expect(after.map((i) => i.key)).toEqual(["b", "a", "m1", "day-2025-12-12"]);
  });
});

describe("days", () => {
  it("split at midnight in the Philippines", () => {
    // 15:59Z is 23:59 in Manila; 16:01Z is 00:01 the next day.
    const items = chatItems(
      [msg(2, { createdAt: "2025-12-11T16:01:00Z" }), msg(1, { createdAt: "2025-12-11T15:59:00Z" })],
      [],
      new Date("2025-12-12T02:00:00Z"),
    );
    expect(items.map((i) => (i.type === "day" ? i.label : i.type))).toEqual(["message", "Today", "message", "Yesterday"]);
  });

  it("names older days by date", () => {
    expect(dayLabel("2025-12-01T02:00:00Z", new Date("2025-12-12T02:00:00Z"))).toMatch(/Dec 1, 2025/);
  });
});

describe("read marks", () => {
  it("finds the newest unread from the other person, never my own", () => {
    expect(newestUnread([msg(4, { mine: true }), msg(3), msg(2)])).toBe(3);
    expect(newestUnread([msg(3, { readAt: "x" }), msg(2, { mine: true })])).toBeNull();
  });

  it("says Seen under the last of mine they read", () => {
    expect(lastSeen([msg(4, { mine: true }), msg(3, { mine: true, readAt: "x" }), msg(1, { readAt: "x" })])).toBe(3);
  });
});

describe("the chat on screen", () => {
  it("is cleared when it leaves, but not by an older screen", () => {
    const leaveA = enterChat("a");
    const leaveB = enterChat("b");
    leaveA();
    expect(openChatErrandId()).toBe("b");
    leaveB();
    expect(openChatErrandId()).toBeNull();
  });

  it("is not stacked on itself by a tapped push", () => {
    expect(chatRouteAction("/chat?errand=a", null)).toBe("push");
    expect(chatRouteAction("/chat?errand=a", "a")).toBe("stay");
    expect(chatRouteAction("/job-chat?errand=b", "a")).toBe("replace");
    expect(chatRouteAction("/request?errand=a", "a")).toBe("push");
  });
});

describe("a push while the app is open", () => {
  it("tells the chat list to read again until it stops listening", () => {
    let reads = 0;
    const stop = onPushArrived(() => reads++);
    pushArrived();
    expect(reads).toBe(1);
    stop();
    pushArrived();
    expect(reads).toBe(1);
  });
});
