# Admin finance (F7.7): short design

**Status:** approach and design approved 2026-12-24 · Torresypther

## Why
Norte records what it earns and part of what it spends, but nowhere shows whether the Bogo pilot pays for itself. Admins need income, expenses, net and the main growth numbers, month by month.

## Goals
- One Finance page in web-admin with a month picker.
- Commission, voucher cost and Xendit fees come from existing records; nobody retypes them.
- Admins add every other expense by hand. Mistakes are voided with a reason, never edited or deleted.
- Growth numbers sit beside the money, compared with the month before.

## Non-goals
Tax filing, payroll, receipt uploads, recurring expenses, budgets, forecasts, per-zone reports, a separate finance role.

## Anti-goals
- Counting rider top-ups, goods, or the rider's share of a fee as Norte's income.
- Presenting an unfinished month as if it were a full one.
- Being taken for official books. The page says it is a management view.

## Approaches
1. **Calculate months in the database, keep expenses in one new table (chosen).** Totals stay correct at any volume, and past activity shows up from day one.
2. Read rows and add them up in the page, as the Overview does. No new calculation function, but it downloads every ledger row for six months on each visit.
3. A full double-entry ledger. Suits statutory accounts, but is far more than a pilot needs and duplicates `rider_credit_ledger`.

## What each number means
All months are Asia/Manila calendar months. Money is centavos.

| Number | Source |
|---|---|
| Income | Commission actually charged: `rider_credit_ledger` rows with entry `commission`, sign flipped |
| Vouchers | `rider_credit_ledger` rows with entry `promo`, by the date Norte paid the rider |
| Xendit fees | `rider_credit_topups.fee_centavos` on paid Xendit rows, by `paid_at`. Paid rows with no fee yet are counted and shown as "not recorded yet" |
| Other expenses | `business_expenses` that are not voided, by `spent_on` |
| Net | Income − vouchers − Xendit fees − other expenses |
| Rider credit held | Top-ups + promo + adjustments + commission up to the month's end. Excludes `hold`/`release`, since held credit still belongs to riders. Not income |
| Rider credit corrections | Sum of `adjustment` rows, on its own line and outside net: some fix errors, others are real costs |
| Delivered errands | `errand_settlements` rows |
| Active customers / riders | Distinct people on those settlements |
| New customers | Active customers whose first-ever settlement is in the month |
| Repeat customers | Active customers with a settlement in an earlier month |
| Net per delivery | Net ÷ delivered errands; "–" when there are none |

**Known difference:** the Overview's commission comes from `errand_settlements`, which also counts errands accepted before rider credit shipped (2025-12-04) and never charged. Finance counts only what was charged, so older months can be lower.

## The page
- Header tiles: Income, Expenses, Net, Rider credit held ("not income").
- Six-month chart ending at the chosen month: income and expenses as bars, net as a line.
- "Where the money went": vouchers, Xendit fees, then each expense category; corrections line below.
- "Growth": each number with last month's beside it. A percentage appears only for finished months. The current month reads "so far".
- Expenses: add form, the month's list (voided ones stay, marked) and CSV download. The CSV has the automatic lines too, so its counted amounts add up to net.

**Expense fields:** date (2020-01-01 to today in Manila), amount (over ₱0, up to ₱1,000,000), category, paid to (1–120 characters), note (optional, up to 500). Void reason: 10–500 characters.
**Categories:** Hosting & software, SMS, Maps, Marketing, Salaries, Permits & legal, Other.

## Access and safety
- Every admin sees and edits finances (approved 2026-12-24). Each entry and void records the admin.
- Expenses change only through admin database functions; apps cannot read the table (ADR-016).

## Depends on
F9.1 vouchers (`xyp/customer-vouchers`) merged to `staging`: it adds the `promo` ledger entry. F6.3 is already on `staging`; its fees stay at ₱0 until Xendit is on.
