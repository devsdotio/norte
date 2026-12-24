# Admin Finance (F7.7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Finance page in web-admin showing monthly income, expenses, net and growth, with hand-entered expenses.

**Architecture:** One migration adds `business_expenses`, two write functions and a read function returning one row per month. `@norte/shared` holds the categories and the net formula. The page follows Promos: `lib/admin` data layer, server actions, client forms.

**Tech Stack:** Postgres (Supabase) + pgTAP, TypeScript, Next.js 15, Recharts 3, Vitest, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-admin-finance-design.md`

## Global Constraints

- **Prerequisite:** `xyp/customer-vouchers` is merged to `staging`, then `origin/staging` is merged into `xyp/admin-finance`. Don't start Task 1 before `supabase/migrations/20260101090000_customer_vouchers_schema.sql` is on the branch.
- Branch `xyp/admin-finance`; PR with `--base staging`. No AI attribution lines in commits or the PR.
- Money is `bigint` centavos. Months are Asia/Manila, keyed `YYYY-MM-01`.
- Writes only through `SECURITY DEFINER` functions with `set search_path = ''`, granted to `service_role` only.
- Expense limits: amount 1–100000000 centavos; date 2020-01-01 to today (Manila); paid to 1–120 characters; note up to 500; void reason 10–500.
- Category keys: `hosting`, `sms`, `maps`, `marketing`, `salaries`, `permits`, `other`.
- Add tests; don't edit existing assertions (`docs/TESTING.md`).
- Don't push the migration to hosted without the developer's OK; older migrations are waiting there too.

## Review Focus

1. Activity around midnight at a month's edge belongs to the Manila month, not the UTC one (Task 1).
2. A month with no activity shows ₱0 and "–", never a missing month, `NaN` or `Infinity` (Tasks 1, 2).
3. A paid Xendit top-up without a recorded fee is flagged, not silently treated as free (Tasks 1, 4).
4. A double click on Add expense records one expense (Task 4).
5. A payee such as `=HYPERLINK(...)` opens as text in Excel (Task 5).

---

### Task 1: Expense records and monthly numbers (database)

**Files:**
- Create: `supabase/migrations/20260106090000_admin_finance.sql` (use a later timestamp if the head has moved)
- Create: `supabase/tests/admin_finance.test.sql`
- Modify: `supabase/tests/permission_matrix.test.sql`, `supabase/tests/permission_actors.test.sql` (add rows only)

**Interfaces:**
- Consumes: `public.assert_admin_actor(uuid)`; tables `rider_credit_ledger`, `rider_credit_topups`, `errand_settlements`.
- Produces:
  - `business_expenses(id uuid, spent_on date, amount_centavos bigint, category text, payee text, note text, created_by uuid, created_at timestamptz, voided_at timestamptz, voided_by uuid, void_reason text)`
  - `admin_add_expense(p_admin_id uuid, p_spent_on date, p_amount_centavos bigint, p_category text, p_payee text, p_note text) returns uuid`
  - `admin_void_expense(p_admin_id uuid, p_expense_id uuid, p_reason text) returns void`
  - `admin_finance_months(p_admin_id uuid, p_month date, p_months integer default 6)` returning a table, oldest month first: `month date, commission_centavos bigint, voucher_centavos bigint, xendit_fee_centavos bigint, xendit_fees_missing integer, adjustment_centavos bigint, rider_credit_held_centavos bigint, expenses jsonb, delivered integer, active_customers integer, new_customers integer, active_riders integer`. `expenses` maps category key to centavos, `{}` when empty.

- [ ] **Step 1: Write the failing SQL tests.** Use the fixture style of `customer_vouchers.test.sql` (`pg_temp.u`, `pg_temp.as_`, rolled back). Use months in 2024 so hosted data can't interfere, and filter the held-credit assertion to a before/after difference. Assertions:
  - `authenticated` and `anon` get `42501` on select from `business_expenses`; `service_role` gets `42501` on direct insert, update and delete.
  - Adding an expense stores trimmed text and `created_by`; a blank note is stored as null.
  - Refused with `22023`: amount 0, amount 100000001, tomorrow's Manila date, 2019-12-31, category `rent`, blank payee, 121-character payee, 501-character note.
  - Void: a 9-character reason is refused; success sets the three void columns; a second void is refused with `This expense was already voided.`
  - A settlement at `2024-01-31 16:30:00+00` counts in February 2024; one at `2024-01-31 15:30:00+00` counts in January.
  - Ledger rows commission −660, promo 2000, adjustment −500 give `commission_centavos` 660, `voucher_centavos` 2000, `adjustment_centavos` −500. A hold of −660 with its release leaves held credit unchanged; an open hold also leaves it unchanged.
  - Paid Xendit rows with fees 230 and null give `xendit_fee_centavos` 230 and `xendit_fees_missing` 1. A manual top-up counts in neither.
  - Expenses of 10000 and 5000 in `sms`, plus a voided 99999, give `{"sms": 15000}`.
  - A customer with settlements in January and February is new in January and not in February; two settlements in one month count as one active customer.
  - `p_months => 6` always returns 6 rows, with zeros and `{}` in empty months. `p_months` of 0 or 25 is refused.
  - All three functions refuse a non-admin id with `42501`.
- [ ] **Step 2: Add permission rows.** In `permission_matrix`, add the three functions as class `'service'`. In `permission_actors`, add refusals for `c_other` as `service_role` and `c_own` as `authenticated`, copying the `admin_adjust_rider_credit` lines.
- [ ] **Step 3: Run** `pnpm test:db` (local Docker). Expected: FAIL, `business_expenses` does not exist.
- [ ] **Step 4: Write the migration.**
  - Table checks mirror the limits above, except "not in the future", which lives in the function. Void columns are all null or all set. Both admin columns reference `profiles (id) on delete restrict`.
  - Enable RLS with no policies. Revoke all from `public, anon, authenticated`; revoke writes from `service_role`, grant it `select`.
  - `admin_void_expense` locks the row with `for update`. Unknown id raises `Expense not found.`
  - `admin_finance_months` builds months with `generate_series` and left-joins one pre-aggregated subquery per source, so joins can't multiply sums. Bounds are `month::timestamp at time zone 'Asia/Manila'`.
  - Paid Xendit rows are `method = 'xendit' and paid_at is not null`.
  - Indexes: `errand_settlements (created_at)`, `errand_settlements (customer_id, created_at)`, `rider_credit_ledger (created_at)`, `business_expenses (spent_on)`.
  - Comment held credit: `shortcut: sums the whole ledger, add monthly balances when this read passes 500 ms`.
- [ ] **Step 5: Run** `pnpm test:db`. Expected: PASS, including both permission files. Without Docker, `pnpm test:db:hosted` applies and rolls back on the live project: ask the developer first.
- [ ] **Step 6: Review** the migration with the `rls-reviewer` subagent; fix what it confirms.
- [ ] **Step 7: Commit** `F7.7: expense records and monthly finance numbers`

### Task 2: Net formula and categories (shared)

**Files:**
- Create: `packages/shared/src/domain/finance.ts`, `packages/shared/src/domain/finance.test.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces:
  - `EXPENSE_CATEGORIES: readonly ExpenseCategory[]` and `EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string>`, labels as in the spec
  - `type FinanceMonth = { month: string; commissionCentavos: number; voucherCentavos: number; xenditFeeCentavos: number; xenditFeesMissing: number; adjustmentCentavos: number; riderCreditHeldCentavos: number; expenses: Partial<Record<ExpenseCategory, number>>; delivered: number; activeCustomers: number; newCustomers: number; activeRiders: number }`
  - `financeTotals(m: FinanceMonth): { incomeCentavos: number; expenseCentavos: number; netCentavos: number; repeatCustomers: number; netPerDeliveryCentavos: number | null }`
  - `percentChange(current: number, previous: number): number | null`

- [ ] **Step 1: Write the failing tests:**

```ts
const base: FinanceMonth = {
  month: "2026-12-01", commissionCentavos: 66_000, voucherCentavos: 20_000, xenditFeeCentavos: 1_000,
  xenditFeesMissing: 0, adjustmentCentavos: -5_000, riderCreditHeldCentavos: 300_000,
  expenses: { hosting: 50_000, sms: 5_000 }, delivered: 100, activeCustomers: 40, newCustomers: 15, activeRiders: 8,
};

it("net leaves out rider credit and corrections", () => {
  expect(financeTotals(base)).toEqual({
    incomeCentavos: 66_000, expenseCentavos: 76_000, netCentavos: -10_000,
    repeatCustomers: 25, netPerDeliveryCentavos: -100,
  });
});
it("has no net per delivery without deliveries", () => {
  expect(financeTotals({ ...base, delivered: 0 }).netPerDeliveryCentavos).toBeNull();
});
it("compares months, and only against a positive one", () => {
  expect(percentChange(150, 100)).toBe(50);
  expect(percentChange(50, 0)).toBeNull();
  expect(percentChange(50, -100)).toBeNull();
});
```

- [ ] **Step 2: Run** `pnpm --filter @norte/shared test`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `finance.ts` and export it from the index. Round net per delivery and percentages to whole numbers.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `F7.7: shared finance totals and expense categories`

### Task 3: Admin data layer

**Files:**
- Create: `apps/web-admin/src/lib/admin/finance-rows.ts` (pure), `finance-rows.test.ts`, `finance.ts` (server reads and writes)
- Modify: `apps/web-admin/src/lib/admin/dashboard.ts` (export `allRows`), `apps/web-admin/src/lib/friendly-error.ts`

**Interfaces:**
- Consumes: Task 1 functions; Task 2 types; `manilaMonth`, `manilaDate` from `promo-rows.ts`; `pesoInputToCentavos` from `components/credit/money`.
- Produces:
  - `parseMonth(value: string | undefined, now?: Date): string` returning `YYYY-MM-01`
  - `monthOptions(now?: Date): string[]`: the last 24 months, newest first
  - `mapFinanceMonth(row: FinanceMonthDbRow): FinanceMonth`
  - `type ExpenseForm = { spentOn: string; amountPhp: string; category: string; payee: string; note: string }`
  - `parseExpenseForm(form: ExpenseForm, now?: Date): { expense: ExpenseInput; error?: undefined } | { expense?: undefined; error: string }`, where `ExpenseInput = { spentOn: string; amountCentavos: number; category: ExpenseCategory; payee: string; note: string | null }`
  - `type ExpenseRow = ExpenseInput & { id: string; addedBy: string; voidedAt: string | null; voidReason: string | null }`
  - `fetchFinanceMonths(month: string): Promise<FinanceMonth[]>`, `fetchExpenses(month: string): Promise<ExpenseRow[]>`, `addExpense(input: ExpenseInput): Promise<void>`, `voidExpense(id: string, reason: string): Promise<void>`

- [ ] **Step 1: Write the failing tests** for the pure file, with `now = new Date("2026-12-31T17:00:00Z")` (already January 2027 in Manila):
  - `parseMonth("2026-11", now)` is `"2026-11-01"`; `undefined`, `"2026-13"`, `"abc"`, `"2019-12"` and `"2027-02"` all give `"2027-01-01"`.
  - `monthOptions(now)` has 24 entries, first `"2027-01-01"`, last `"2025-02-01"`.
  - `mapFinanceMonth` turns bigint strings (`"66000"`) into numbers.
  - `parseExpenseForm` turns `"1,250.50"` into `125050` and a blank note into `null`; accepts `2027-01-01` and refuses `2027-01-02`. It refuses `0`, `-5`, `1000000.01`, `2026-02-30`, category `rent` and a blank payee, each with its own sentence.
- [ ] **Step 2: Run** `pnpm --filter @norte/web-admin test`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Every function in `finance.ts` calls `assertAdmin()` first and uses `createServiceClient()`. `fetchExpenses` reads through `allRows`, ordered by `spent_on` descending then `id`, and gets the admin's name through the `created_by` relation. Add `Expense not found` to the friendly errors: "We couldn't find that expense. Refresh the page to see the latest."
- [ ] **Step 4: Run** the tests and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `F7.7: finance data layer`

### Task 4: Finance page with totals and expenses

**Files:**
- Create: `apps/web-admin/src/app/(admin)/finance/page.tsx`, `apps/web-admin/src/app/(admin)/finance/actions.ts`, `apps/web-admin/src/components/finance/expense-forms.tsx`
- Modify: `apps/web-admin/src/config/navigation.ts` (after Promos, icon `ChartColumn`), `apps/web-admin/src/components/admin/route-skeletons.tsx`, `apps/web-admin/e2e/admin.spec.ts` (add a test)

**Interfaces:**
- Consumes: everything Task 3 produces; `financeTotals`.
- Produces: `addExpenseAction(form: ExpenseForm)` and `voidExpenseAction(id: string, reason: string)`, both `Promise<{ error?: string }>`; components `ExpenseForm` and `VoidExpenseControl`.

- [ ] **Step 1: Run `ui-consistency:finding-patterns`** for this page. Reference page: Promos (`AdminHeader`, `Card`, `TableFrame`, `Notice`, `ReasonField`, its input classes and `useAction` busy guard).
- [ ] **Step 2: Write the failing Playwright test** `Finance: add an expense once, then void it`: open `/finance`; add ₱123.45 to SMS with a unique payee by double-clicking **Add expense**; expect exactly one row, still there after a reload; void it with the reason "E2E: entered by mistake"; expect the row marked "Voided" and the Expenses tile back to its starting value.
- [ ] **Step 3: Build the page.**
  - The month picker is a GET form: a `<select name="month">` from `monthOptions` and a **Show** button, as in the Promos search.
  - Load months and expenses with `Promise.allSettled`; each failure shows its own `Notice`, never zeros.
  - Header tiles as in the spec. The current month's notes read "so far". A negative net shows a minus before the peso sign (`-₱100.00`).
  - "Where the money went" lists the non-zero lines. If `xenditFeesMissing > 0`, add "N Xendit fees not recorded yet, so expenses may be higher."
  - Under the title: "A management view, not official accounting books."
  - By the form: "Vouchers and Xendit fees are added automatically. Don't enter them here."
  - Actions validate again with `parseExpenseForm`, return errors rather than throwing, and revalidate `/finance`.
- [ ] **Step 4: Run** the Playwright test on the local stack, then `pnpm typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 5: Commit** `F7.7: finance page with expenses`

### Task 5: Chart, growth and CSV

**Files:**
- Create: `apps/web-admin/src/components/finance/finance-chart.tsx`, `apps/web-admin/src/components/finance/growth-card.tsx`, `apps/web-admin/src/lib/admin/finance-csv.ts`, `finance-csv.test.ts`, `apps/web-admin/src/app/api/finance-export/route.ts`
- Modify: `apps/web-admin/src/app/(admin)/finance/page.tsx`

**Interfaces:**
- Consumes: `FinanceMonth[]` (the last is the chosen month, the one before it the comparison), `financeTotals`, `percentChange`, `ExpenseRow[]`.
- Produces: `financeCsv(month: FinanceMonth, expenses: ExpenseRow[]): string`; `GET /api/finance-export?month=YYYY-MM`.

- [ ] **Step 1: Write the failing CSV tests:**
  - Header: `Date,Type,Category,Paid to,Note,Amount (PHP),Status,Added by`.
  - Three automatic lines come first: commission positive; vouchers and Xendit fees negative. Expenses follow, negative.
  - The amounts of rows with status `Counted` add up to `financeTotals(month).netCentavos / 100`; voided rows have status `Voided`.
  - `Globe, "Cebu"` is quoted and its quotes doubled. A payee or note starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'`; negative amounts don't.
  - The file starts with a UTF-8 BOM and uses CRLF.
- [ ] **Step 2: Run** `pnpm --filter @norte/web-admin test`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the CSV and route.** The route returns 401 without `getAdminSession()`, as `api/kyc-document` does, and sends `Cache-Control: private, no-store` and filename `norte-finance-YYYY-MM.csv`.
- [ ] **Step 4: Build the chart.** Read the `dataviz` skill first. Recharts `ComposedChart` on one peso axis with a zero line: income bars `uiColor.info`, expense bars `uiColor.accent`, net line `uiColor.ink`. Follow `errands-per-day-chart.tsx` for the legend, tooltip, empty state and screen-reader table.
- [ ] **Step 5: Build the growth card:** the six growth numbers from the spec, each with last month's value. Pass `percentChange` only when the chosen month is finished.
- [ ] **Step 6: Verify the UI** with `ui-consistency:verifying`. Check in the browser: an empty month, a negative month, the current month and a 1024 px window.
- [ ] **Step 7: Run** `pnpm verify`. Expected: PASS.
- [ ] **Step 8: Commit** `F7.7: finance chart, growth and CSV`

### Task 6: Docs and pull request

**Files:**
- Modify: `docs/FEATURES.md`, `docs/PHASE1_STATUS.md`, `docs/DATABASE.md`, `docs/PAYMENTS.md`, `docs/DECISIONS.md`, `AGENTS.md`, `docs/team/WORKBOARD.md`

- [ ] **Step 1:** Add F7.7 to both trackers. Record the table, functions and indexes in `DATABASE.md`; update the migration head and count in `AGENTS.md` and `PHASE1_STATUS.md`.
- [ ] **Step 2:** Add the spec's "What each number means" table to `PAYMENTS.md` under Platform revenue. Correct that section's stale claim that commission deduction is "not built".
- [ ] **Step 3:** Add the next free ADR: finance is a monthly management view calculated from the ledger, plus void-only expenses; all admins have access.
- [ ] **Step 4:** Run `/handoff`, commit, push, and open the PR with `--base staging`. State that the migration is not on hosted.
