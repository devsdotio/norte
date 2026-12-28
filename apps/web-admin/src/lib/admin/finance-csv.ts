import { EXPENSE_CATEGORY_LABEL, type FinanceMonth } from "@norte/shared";

import type { ExpenseRow } from "./finance-rows";

/** Text a person typed: quoted when needed, and never run as a formula by Excel. */
function cell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** One month as a spreadsheet: the automatic lines, then each expense. The amounts marked Counted add up to net. */
export function financeCsv(month: FinanceMonth, expenses: ExpenseRow[]): string {
  const php = (centavos: number) => (centavos / 100).toFixed(2);
  const spent = (centavos: number) => php(centavos === 0 ? 0 : -centavos);
  const auto = (type: string, category: string, amount: string) =>
    [month.month.slice(0, 7), type, category, "", "", amount, "Counted", "Automatic"].join(",");
  const lines = [
    "Date,Type,Category,Paid to,Note,Amount (PHP),Status,Added by",
    auto("Income", "Commission", php(month.commissionCentavos)),
    auto("Expense", "Vouchers", spent(month.voucherCentavos)),
    auto("Expense", "Payment provider fees", spent(month.providerFeeCentavos)),
    ...expenses.map((e) =>
      [
        e.spentOn,
        "Expense",
        EXPENSE_CATEGORY_LABEL[e.category],
        cell(e.payee),
        cell(e.note ?? ""),
        spent(e.amountCentavos),
        e.voidedAt ? "Voided" : "Counted",
        cell(e.addedBy),
      ].join(","),
    ),
  ];
  // The byte-order mark makes Excel read ₱ and ñ correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
