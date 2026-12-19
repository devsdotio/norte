import { needsBudgetApproval, phpToCentavos, type RequestKind, type SettlementMode } from "@norte/shared";

/**
 * The rider's fast receipt step (spec 2026-12-19-pabili-flow-v3, §4.3): Done shopping → camera → the grand total on a
 * big number pad → swipe. Pure rules for the pad and the budget line, tested without rendering.
 */

export type ReceiptKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "back";

/** Pad layout, row by row. */
export const RECEIPT_KEYS: readonly (readonly ReceiptKey[])[] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [".", "0", "back"],
];

/** Most whole-peso digits: ₱9,999,999, far above any tier's float cap. */
export const RECEIPT_MAX_PESO_DIGITS = 7;

/**
 * The amount after one key. Pesos and up to 2 centavo digits; no leading zeros ("0" then "5" is "5", but "0." stays);
 * one dot; keys that would break these rules are ignored, so the pad never shows an amount it can't submit.
 */
export function pressReceiptKey(value: string, key: ReceiptKey): string {
  if (key === "back") return value.slice(0, -1);
  const [whole = "", cents] = value.split(".");
  if (key === ".") {
    if (cents !== undefined) return value;
    return whole === "" ? "0." : `${value}.`;
  }
  if (cents !== undefined) return cents.length >= 2 ? value : `${value}${key}`;
  if (whole === "0") return key;
  if (whole.length >= RECEIPT_MAX_PESO_DIGITS) return value;
  return `${value}${key}`;
}

/** The typed total in centavos, or null when nothing above zero is typed. */
export function receiptTotalCentavos(value: string): number | null {
  const php = Number.parseFloat(value);
  return Number.isFinite(php) && php > 0 ? phpToCentavos(php) : null;
}

/** "462.5" → "462.50", "1250" → "1,250": how the pad shows the amount. */
export function formatReceiptEntry(value: string): string {
  if (value === "") return "0";
  const [whole = "", cents] = value.split(".");
  const grouped = (whole === "" ? "0" : whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return cents === undefined ? grouped : `${grouped}.${cents}`;
}

/**
 * The line under the amount:
 * - `empty`: nothing typed yet;
 * - `within`: at or under the customer's budget;
 * - `over`: over the budget but within what the rider may spend without asking (110%, or an approved amount);
 * - `needs_approval`: the server will refuse it until the customer approves (F6.5): the swipe asks instead.
 */
export type ReceiptCheck = "empty" | "within" | "over" | "needs_approval";

export function receiptCheck(input: {
  kind: RequestKind;
  settlementMode: SettlementMode;
  totalCentavos: number | null;
  budgetCentavos: number;
  approvedCentavos: number | null;
}): ReceiptCheck {
  if (input.totalCentavos == null) return "empty";
  if (
    needsBudgetApproval({
      kind: input.kind,
      settlementMode: input.settlementMode,
      totalCentavos: input.totalCentavos,
      budgetCentavos: input.budgetCentavos,
      approvedCentavos: input.approvedCentavos,
    })
  ) {
    return "needs_approval";
  }
  return input.totalCentavos > input.budgetCentavos ? "over" : "within";
}
