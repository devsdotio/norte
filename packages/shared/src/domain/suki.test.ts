import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  SUKI,
  canAddSuki,
  errandsTogetherLabel,
  isSukiAvailability,
  sortSukis,
  sukiAvailabilityLabel,
  sukiFirstName,
  sukiUnlockHint,
} from "./suki";

const SQL = readFileSync(
  join(__dirname, "../../../../supabase/migrations/20251215090000_customer_sukis.sql"),
  "utf8",
);

describe("suki unlock (F9.5, ADR-045)", () => {
  it("opens after 3 delivered errands, not before", () => {
    expect(canAddSuki({ errandsTogether: 2, isSuki: false, sukiCount: 0 })).toBe(false);
    expect(canAddSuki({ errandsTogether: 3, isSuki: false, sukiCount: 0 })).toBe(true);
  });

  it("not twice, and not past the cap", () => {
    expect(canAddSuki({ errandsTogether: 5, isSuki: true, sukiCount: 1 })).toBe(false);
    expect(canAddSuki({ errandsTogether: 5, isSuki: false, sukiCount: SUKI.maxPerCustomer })).toBe(false);
  });

  it("counts down to the unlock", () => {
    expect(sukiUnlockHint({ errandsTogether: 0, isSuki: false, name: "Juan D." })).toBeNull();
    expect(sukiUnlockHint({ errandsTogether: 1, isSuki: false, name: "Juan D." })).toBe(
      "2 more errands with Juan D. to make them your suki",
    );
    expect(sukiUnlockHint({ errandsTogether: 2, isSuki: false, name: "Juan D." })).toBe(
      "1 more errand with Juan D. to make them your suki",
    );
    expect(sukiUnlockHint({ errandsTogether: 3, isSuki: false, name: "Juan D." })).toBeNull();
    expect(sukiUnlockHint({ errandsTogether: 1, isSuki: true, name: "Juan D." })).toBeNull();
  });
});

describe("names", () => {
  it("books by first name", () => {
    expect(sukiFirstName("Juan D.")).toBe("Juan");
    expect(sukiFirstName("  Ana  R. ")).toBe("Ana");
    expect(sukiFirstName("Your rider")).toBe("Your");
  });
});

describe("availability", () => {
  it("is one of three words", () => {
    expect(["available", "busy", "offline"].every(isSukiAvailability)).toBe(true);
    expect(isSukiAvailability("online")).toBe(false);
    expect(sukiAvailabilityLabel("busy")).toBe("On a job");
  });

  it("orders the Home row available, busy, offline, then oldest first", () => {
    const sorted = sortSukis([
      { id: "a", availability: "offline", createdAt: "2026-01-01" },
      { id: "b", availability: "busy", createdAt: "2026-01-01" },
      { id: "c", availability: "available", createdAt: "2026-02-01" },
      { id: "d", availability: "available", createdAt: "2026-01-01" },
    ] as const);
    expect(sorted.map((s) => s.id)).toEqual(["d", "c", "b", "a"]);
  });

  it("labels errands together", () => {
    expect(errandsTogetherLabel(1)).toBe("1 errand together");
    expect(errandsTogetherLabel(8)).toBe("8 errands together");
  });
});

describe("the migration uses the same numbers", () => {
  it("3 errands, 10 sukis", () => {
    expect(SQL).toContain(`suki_errands_together(v_uid, p_rider_id) < ${SUKI.minErrandsTogether}`);
    expect(SQL).toContain(`together >= ${SUKI.minErrandsTogether}`);
    expect(SQL).toContain(`v_count >= ${SUKI.maxPerCustomer}`);
    expect(SQL).toContain(`limit ${SUKI.maxPerCustomer};`);
  });

  it("availability words match", () => {
    for (const word of ["available", "busy", "offline"]) expect(SQL).toContain(`'${word}'`);
  });
});
