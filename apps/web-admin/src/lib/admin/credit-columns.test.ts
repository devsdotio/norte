import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ONLINE_TOPUP_SELECT, RECONCILIATION_ITEM_SELECT } from "./credit-columns";

const dir = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const all = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(dir + f, "utf8"))
  .join("\n");

const columns = (select: string) =>
  select
    .replace(/\w+:[^(]*\([^)]*\)/g, "") // embedded relations
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);

/** Columns a table ends up with: created (under either name), added, renamed. */
function tableColumns(names: string[]): Set<string> {
  const out = new Set<string>();
  for (const name of names) {
    const create = all.match(new RegExp(`create table if not exists public\\.${name} \\(([\\s\\S]*?)\\n\\);`));
    for (const line of create?.[1]?.split("\n") ?? []) {
      const m = line.trim().match(/^([a-z_]+)\s/);
      const col = m?.[1];
      if (col && !["constraint", "primary", "unique", "check"].includes(col)) out.add(col);
    }
    for (const m of all.matchAll(new RegExp(`alter table public\\.${name}[\\s\\S]*?;`, "g"))) {
      for (const a of m[0].matchAll(/add column if not exists ([a-z_]+)/g)) if (a[1]) out.add(a[1]);
      const r = m[0].match(/rename column ([a-z_]+) to ([a-z_]+)/);
      if (r?.[1] && r[2]) {
        out.delete(r[1]);
        out.add(r[2]);
      }
    }
  }
  return out;
}

describe("admin selects only columns the migrations define (F6.3, ADR-066)", () => {
  it("payment_reconciliation_items", () => {
    const have = tableColumns(["xendit_reconciliation_items", "payment_reconciliation_items"]);
    for (const c of columns(RECONCILIATION_ITEM_SELECT)) expect(have, c).toContain(c);
    expect(have).not.toContain("payment_request_id");
  });

  it("rider_credit_topups (online list)", () => {
    const have = tableColumns(["rider_credit_topups"]);
    for (const c of columns(ONLINE_TOPUP_SELECT)) expect(have, c).toContain(c);
    expect(have).not.toContain("xendit_payment_request_id");
  });
});
