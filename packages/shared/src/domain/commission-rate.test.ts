import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { commissionOnDeliveryCentavos, PILOT_PLATFORM_COMMISSION_RATE } from "./payments";

/**
 * Norte's 12% commission (ADR-010, PHASE1_LOCKED.md) lives in three places that must agree: the shared constant (app
 * labels and the rider's "you keep" line), `public.commission_for_delivery_fee` (every hold, charge and release in the
 * database) and the e2e scripts' own copy. Decided 2026-12-16: the rate stays fixed; these tests keep the copies in step.
 */
const ROOT = join(__dirname, "../../../..");
const MIGRATIONS = join(ROOT, "supabase/migrations");

/** The live body of every public function: the last migration (by file name) that creates it wins. */
function liveFunctions(): Map<string, { file: string; body: string }> {
  const live = new Map<string, { file: string; body: string }>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8").replace(/\r\n/g, "\n");
    const header = /create (?:or replace )?function public\.(\w+)\s*\(/gi;
    for (let m = header.exec(sql); m; m = header.exec(sql)) {
      const open = sql.indexOf("$$", m.index);
      const close = open < 0 ? -1 : sql.indexOf("$$", open + 2);
      if (close < 0) continue;
      live.set(m[1]!, { file, body: sql.slice(open + 2, close) });
    }
  }
  return live;
}

const LIVE = liveFunctions();
// The rate as written in SQL and JS, e.g. "0.12" (no float noise: 0.12 * 1 prints as 0.12).
const RATE = String(PILOT_PLATFORM_COMMISSION_RATE);

describe("commission rate", () => {
  it("is 12% of the delivery fee, one constant in the app", () => {
    expect(PILOT_PLATFORM_COMMISSION_RATE).toBe(0.12);
    expect(PHASE1_BOGO.commissionRateOnDelivery).toBe(PILOT_PLATFORM_COMMISSION_RATE);
  });

  it("is the rate commission_for_delivery_fee uses in the database", () => {
    const fn = LIVE.get("commission_for_delivery_fee");
    expect(fn, "commission_for_delivery_fee is defined in a migration").toBeDefined();
    expect(fn!.body.replace(/\s+/g, " ")).toContain(`round(coalesce(p_delivery_fee_centavos, 0) * ${RATE})::bigint`);
  });

  it("is computed only by commission_for_delivery_fee: no other live function has its own copy", () => {
    const copies = [...LIVE]
      .filter(([name, { body }]) => name !== "commission_for_delivery_fee" && body.includes(`* ${RATE}`))
      .map(([name, { file }]) => `${name} (${file})`);
    expect(copies).toEqual([]);
  });

  it("would notice a copy: replaced versions of rider_settle_errand still have one", () => {
    // 20251129140000 computed round(fee * 0.12) inline; later migrations replaced it with the function.
    const old = readFileSync(join(MIGRATIONS, "20251129140000_door_settlement_f2_6.sql"), "utf8");
    expect(old).toContain(`* ${RATE}`);
    expect(LIVE.get("rider_settle_errand")?.file).not.toBe("20251129140000_door_settlement_f2_6.sql");
    // Since 20251228090000 the door settlement lives in settle_errand_at_door, which rider_settle_errand calls.
    expect(LIVE.get("rider_settle_errand")?.body).toContain("public.settle_errand_at_door(");
    expect(LIVE.get("settle_errand_at_door")?.body).toContain("public.commission_for_delivery_fee(");
  });

  it("is the e2e scripts' only copy", () => {
    const e2e = readFileSync(join(ROOT, "scripts/e2e/flows/errand.mjs"), "utf8");
    expect(e2e).toContain(`export const COMMISSION_RATE = ${RATE};`);
    const dir = join(ROOT, "scripts/e2e");
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".mjs"));
    const strays = files.filter((f) => {
      const text = readFileSync(join(dir, f), "utf8");
      return text.split(RATE).length - 1 > (f.replace(/\\/g, "/") === "flows/errand.mjs" ? 1 : 0);
    });
    expect(strays).toEqual([]);
  });

  it("rounds like the database: round() on an exact numeric, half away from zero", () => {
    // fee × 12 / 100 in integers, rounded half up (fees are never negative).
    for (let fee = 0; fee <= 200_000; fee += 7) {
      expect(commissionOnDeliveryCentavos(fee)).toBe(Math.floor((fee * 12 + 50) / 100));
    }
  });
});
