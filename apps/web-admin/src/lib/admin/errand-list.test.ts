import { describe, expect, it } from "vitest";

import { chunks, isOpenErrandStatus, opsErrandOrder, type OrderableErrand } from "./errand-list";

const row = (id: string, status: string, createdAt: string, extra: Partial<OrderableErrand> = {}): OrderableErrand => ({
  id,
  status,
  createdAt,
  stuck: false,
  statusChangedAt: createdAt,
  ...extra,
});

describe("opsErrandOrder", () => {
  it("keeps an open errand that is older than every recent one", () => {
    // The bug: only the newest 50 were read, so a job stuck since last week fell off the page.
    const old = row("old", "in_transit", "2026-12-01T00:00:00Z", { stuck: true });
    const recent = Array.from({ length: 50 }, (_, i) =>
      row(`r${i}`, "delivered", `2026-12-24T${String(i % 24).padStart(2, "0")}:00:00Z`),
    );
    const shown = opsErrandOrder([old], recent);
    expect(shown).toHaveLength(51);
    expect(shown[0]?.id).toBe("old");
  });

  it("puts stuck errands first, the longest stuck first, then other open ones, newest first", () => {
    const shown = opsErrandOrder(
      [
        row("open-new", "awaiting_rider", "2026-12-24T09:00:00Z"),
        row("stuck-2h", "purchasing", "2026-12-24T05:00:00Z", { stuck: true, statusChangedAt: "2026-12-24T06:00:00Z" }),
        row("open-old", "confirmed", "2026-12-24T07:00:00Z"),
        row("stuck-5h", "in_transit", "2026-12-24T06:00:00Z", { stuck: true, statusChangedAt: "2026-12-24T03:00:00Z" }),
      ],
      [],
    );
    expect(shown.map((r) => r.id)).toEqual(["stuck-5h", "stuck-2h", "open-new", "open-old"]);
  });

  it("lists closed errands after the open ones, newest first, and each errand once", () => {
    const open = row("a", "in_transit", "2026-12-24T08:00:00Z");
    const shown = opsErrandOrder(
      [open],
      [
        row("c", "delivered", "2026-12-24T06:00:00Z"),
        // The same errand can come back in both reads.
        open,
        row("b", "cancelled", "2026-12-24T07:00:00Z"),
      ],
    );
    expect(shown.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("uses the open read when a row also appears, changed, in the recent one", () => {
    const shown = opsErrandOrder(
      [row("x", "in_transit", "2026-12-24T08:00:00Z")],
      [row("x", "delivered", "2026-12-24T08:00:00Z")],
    );
    expect(shown).toHaveLength(1);
    expect(shown[0]?.status).toBe("in_transit");
  });
});

describe("isOpenErrandStatus", () => {
  it("counts every status ops may still have to act on, disputed included", () => {
    for (const s of ["awaiting_rider", "awaiting_confirm", "confirmed", "purchasing", "picking_up", "in_transit", "disputed"]) {
      expect(isOpenErrandStatus(s)).toBe(true);
    }
    for (const s of ["delivered", "cancelled", "draft", ""]) {
      expect(isOpenErrandStatus(s)).toBe(false);
    }
  });
});

describe("chunks", () => {
  it("splits a long id list so no request URL grows without bound", () => {
    const ids = Array.from({ length: 250 }, (_, i) => String(i));
    expect(chunks(ids, 100).map((c) => c.length)).toEqual([100, 100, 50]);
    expect(chunks([], 100)).toEqual([]);
  });
});
