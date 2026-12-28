import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ACCOUNT_DELETION_BLOCKS,
  accountDeletionBlockMessage,
  isAccountDeletionBlock,
  isAccountDeletionConfirmed,
} from "./account-deletion";

const migration = readFileSync(
  fileURLToPath(new URL("../../../../supabase/migrations/20260119090000_account_delete_refuses_on_hold.sql", import.meta.url)),
  "utf8",
);
const edgeFunction = readFileSync(
  fileURLToPath(new URL("../../../../supabase/functions/delete-account/account.ts", import.meta.url)),
  "utf8",
);

describe("account deletion blocks", () => {
  it("are the codes account_delete returns, and the Edge Function passes on", () => {
    for (const code of ACCOUNT_DELETION_BLOCKS) {
      expect(migration).toContain(`return '${code}';`);
      expect(edgeFunction).toContain(`"${code}"`);
    }
  });

  it("each tell the person what to do", () => {
    for (const code of ACCOUNT_DELETION_BLOCKS) {
      expect(accountDeletionBlockMessage[code]).toMatch(/try again/);
    }
  });

  it("sends a customer on hold to Norte support", () => {
    expect(isAccountDeletionBlock("customer_on_hold")).toBe(true);
    expect(accountDeletionBlockMessage.customer_on_hold).toMatch(/on hold/);
    expect(accountDeletionBlockMessage.customer_on_hold).toMatch(/Norte support/);
    // Older apps show the Edge Function's own copy of this sentence: keep the two the same.
    expect(edgeFunction).toContain(JSON.stringify(accountDeletionBlockMessage.customer_on_hold));
  });

  it("recognises only known codes", () => {
    expect(isAccountDeletionBlock("credit_left")).toBe(true);
    expect(isAccountDeletionBlock("deleted")).toBe(false);
    expect(isAccountDeletionBlock(undefined)).toBe(false);
  });
});

describe("isAccountDeletionConfirmed", () => {
  it("needs the word DELETE, in any case, spaces trimmed", () => {
    expect(isAccountDeletionConfirmed(" delete ")).toBe(true);
    expect(isAccountDeletionConfirmed("DELETE")).toBe(true);
    expect(isAccountDeletionConfirmed("DELET")).toBe(false);
    expect(isAccountDeletionConfirmed("")).toBe(false);
  });
});
