import { financeTotals, type FinanceMonth } from "@norte/shared";

import { manilaDay } from "./dashboard-series";
import { monthLabel } from "./finance-rows";

/**
 * Pure series builders and formatting helpers for the redesigned Finance chart (F7.9).
 * No Supabase here, so everything is unit-tested in finance-series.test.ts.
 */

export type FinanceDayPoint = {
  /** Asia/Manila calendar day, YYYY-MM-DD. */
  day: string;
  incomeCentavos: number;
  expenseCentavos: number;
  netCentavos: number;
};

export type FinanceRange = "12m" | "6m" | "30d" | "7d";
export type FinanceLens = "overview" | "income" | "expenses" | "net";

export type ChartDatum = {
  key: string;
  axisLabel: string;
  fullLabel: string;
  prevFullLabel: string | null;
  income: number;
  expenses: number;
  net: number;
  prevIncome: number | null;
  prevExpenses: number | null;
  prevNet: number | null;
};

export type SeriesTotals = {
  income: number;
  expenses: number;
  net: number;
};

export type ChartSeriesResult = {
  range: FinanceRange;
  points: ChartDatum[];
  totals: SeriesTotals;
  previousTotals: SeriesTotals | null;
  periodSummary: string;
  comparisonLabel: string;
  hasAnyActivity: boolean;
};

export type DailyFinanceInput = {
  ledger: ReadonlyArray<{ created_at: string; entry: string; amount_centavos: number | string }>;
  topups: ReadonlyArray<{ paid_at: string | null; fee_centavos: number | string | null }>;
  expenses: ReadonlyArray<{ spent_on: string; amount_centavos: number | string }>;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Given "YYYY-MM-01", returns the last calendar day of that month as "YYYY-MM-DD". */
export function monthEndDate(month: string): string {
  const [year, m] = month.slice(0, 7).split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
}

/** Shifts a YYYY-MM-DD date string by `deltaDays` in UTC. */
export function shiftDay(day: string, deltaDays: number): string {
  const base = Date.parse(`${day}T00:00:00Z`);
  return new Date(base + deltaDays * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Buckets ledger entries, PayMongo fees, and manual expenses into `days` consecutive
 * Asia/Manila calendar days ending at `endDay`, oldest first, zero-filled.
 * Matches the accounting rules in `admin_finance_months` (20260110090000).
 */
export function buildDailyFinanceSeries(
  endDay: string,
  days: number,
  input: DailyFinanceInput,
): FinanceDayPoint[] {
  const series: FinanceDayPoint[] = Array.from({ length: days }, (_, i) => ({
    day: shiftDay(endDay, i - (days - 1)),
    incomeCentavos: 0,
    expenseCentavos: 0,
    netCentavos: 0,
  }));
  const byDay = new Map(series.map((p) => [p.day, p]));

  for (const row of input.ledger) {
    const point = byDay.get(manilaDay(new Date(row.created_at)));
    if (!point) continue;
    const amount = Number(row.amount_centavos);
    if (row.entry === "commission") {
      // Commission is stored negative in rider_credit_ledger; flip sign for income.
      point.incomeCentavos += -amount;
    } else if (row.entry === "promo") {
      point.expenseCentavos += amount;
    }
  }

  for (const row of input.topups) {
    if (!row.paid_at || row.fee_centavos == null) continue;
    const point = byDay.get(manilaDay(new Date(row.paid_at)));
    if (!point) continue;
    point.expenseCentavos += Number(row.fee_centavos);
  }

  for (const row of input.expenses) {
    const point = byDay.get(row.spent_on);
    if (!point) continue;
    point.expenseCentavos += Number(row.amount_centavos);
  }

  for (const point of series) {
    point.netCentavos = point.incomeCentavos - point.expenseCentavos;
  }

  return series;
}

/** One-decimal percent change; null when the baseline is missing, zero, or negative. */
export function percentDelta(current: number, previous: number | null): number | null {
  if (previous == null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** "Dec 24" for a YYYY-MM-DD date string. */
export function formatShortDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** "Dec 24, 2026" for a YYYY-MM-DD date string. */
export function formatFullDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function monthAxisLabel(month: string, index: number, prevMonth?: string): string {
  const short = monthLabel(month, "short");
  const [name, year] = short.split(" ");
  const prevYear = prevMonth ? monthLabel(prevMonth, "short").split(" ")[1] : undefined;
  if (index === 0 || (prevYear && year !== prevYear)) {
    return `${name} '${year?.slice(-2) ?? ""}`;
  }
  return name ?? short;
}

function formatDayRange(first: string, last: string): string {
  if (!first || !last) return "";
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  const start = sameYear ? formatShortDay(first) : formatFullDay(first);
  return `${start} – ${formatFullDay(last)}`;
}

function formatMonthRange(first: string, last: string): string {
  if (!first || !last) return "";
  const firstShort = monthLabel(first, "short");
  const lastShort = monthLabel(last, "short");
  if (first.slice(0, 4) === last.slice(0, 4)) {
    return `${firstShort.split(" ")[0]} – ${lastShort}`;
  }
  return `${firstShort} – ${lastShort}`;
}

function sumMonths(slice: readonly FinanceMonth[]): SeriesTotals {
  let income = 0;
  let expenses = 0;
  let net = 0;
  for (const m of slice) {
    const t = financeTotals(m);
    income += t.incomeCentavos;
    expenses += t.expenseCentavos;
    net += t.netCentavos;
  }
  return { income, expenses, net };
}

function sumDays(slice: readonly FinanceDayPoint[]): SeriesTotals {
  let income = 0;
  let expenses = 0;
  let net = 0;
  for (const d of slice) {
    income += d.incomeCentavos;
    expenses += d.expenseCentavos;
    net += d.netCentavos;
  }
  return { income, expenses, net };
}

/** Builds chart points, period totals, and previous-period overlays for any range. */
export function buildChartSeries(
  range: FinanceRange,
  months: readonly FinanceMonth[],
  days: readonly FinanceDayPoint[] | null,
): ChartSeriesResult {
  if (range === "7d" || range === "30d") {
    const n = range === "7d" ? 7 : 30;
    const allDays = days ?? [];
    const current = allDays.slice(-n);
    const hasFullPrev = allDays.length >= n * 2;
    const prevRaw = allDays.length > n ? allDays.slice(Math.max(0, allDays.length - n * 2), allDays.length - n) : [];
    const prevOffset = n - prevRaw.length;

    const points: ChartDatum[] = current.map((d, i) => {
      const prevIndex = i - prevOffset;
      const prev = prevIndex >= 0 ? prevRaw[prevIndex] : undefined;
      return {
        key: d.day,
        axisLabel: formatShortDay(d.day),
        fullLabel: formatFullDay(d.day),
        prevFullLabel: prev ? formatFullDay(prev.day) : null,
        income: d.incomeCentavos,
        expenses: d.expenseCentavos,
        net: d.netCentavos,
        prevIncome: prev ? prev.incomeCentavos : null,
        prevExpenses: prev ? prev.expenseCentavos : null,
        prevNet: prev ? prev.netCentavos : null,
      };
    });

    const totals = sumDays(current);
    const previousTotals = hasFullPrev ? sumDays(prevRaw) : prevRaw.length > 0 ? sumDays(prevRaw) : null;
    const hasAnyActivity = points.some(
      (p) =>
        p.income !== 0 ||
        p.expenses !== 0 ||
        (p.prevIncome ?? 0) !== 0 ||
        (p.prevExpenses ?? 0) !== 0,
    );

    return {
      range,
      points,
      totals,
      previousTotals,
      periodSummary: current.length > 0 ? formatDayRange(current[0]!.day, current.at(-1)!.day) : "",
      comparisonLabel: range === "7d" ? "vs previous 7 days" : "vs previous 30 days",
      hasAnyActivity,
    };
  }

  const n = range === "6m" ? 6 : 12;
  const current = months.slice(-n);
  const prevRaw = months.length > n ? months.slice(Math.max(0, months.length - n * 2), months.length - n) : [];
  const prevOffset = current.length - prevRaw.length;

  const points: ChartDatum[] = current.map((m, i) => {
    const t = financeTotals(m);
    const prevIndex = i - prevOffset;
    const prevMonth = prevIndex >= 0 ? prevRaw[prevIndex] : undefined;
    const prevTotals = prevMonth ? financeTotals(prevMonth) : null;
    return {
      key: m.month,
      axisLabel: monthAxisLabel(m.month, i, i > 0 ? current[i - 1]?.month : undefined),
      fullLabel: monthLabel(m.month, "long"),
      prevFullLabel: prevMonth ? monthLabel(prevMonth.month, "long") : null,
      income: t.incomeCentavos,
      expenses: t.expenseCentavos,
      net: t.netCentavos,
      prevIncome: prevTotals ? prevTotals.incomeCentavos : null,
      prevExpenses: prevTotals ? prevTotals.expenseCentavos : null,
      prevNet: prevTotals ? prevTotals.netCentavos : null,
    };
  });

  const totals = sumMonths(current);
  const previousTotals = prevRaw.length > 0 ? sumMonths(prevRaw) : null;
  const hasAnyActivity = points.some(
    (p) =>
      p.income !== 0 ||
      p.expenses !== 0 ||
      (p.prevIncome ?? 0) !== 0 ||
      (p.prevExpenses ?? 0) !== 0,
  );

  return {
    range,
    points,
    totals,
    previousTotals,
    periodSummary: current.length > 0 ? formatMonthRange(current[0]!.month, current.at(-1)!.month) : "",
    comparisonLabel: range === "6m" ? "vs prior 6 months" : "vs prior 12 months",
    hasAnyActivity,
  };
}

/**
 * Computes clean whole-peso Y-axis domain and ticks (in centavos) so small amounts
 * never render awkward decimals like ₱8.5 or ₱25.5.
 */
export function computeNiceAxis(values: readonly number[]): { domain: [number, number]; ticks: number[] } {
  const finite = values.filter((v) => Number.isFinite(v));
  const rawMin = finite.length > 0 ? Math.min(0, ...finite) : 0;
  const rawMax = finite.length > 0 ? Math.max(0, ...finite) : 0;

  if (rawMin === 0 && rawMax === 0) {
    return { domain: [0, 100_000], ticks: [0, 25_000, 50_000, 75_000, 100_000] };
  }

  const minPhp = rawMin / 100;
  const maxPhp = rawMax / 100;
  const spanPhp = maxPhp - minPhp;
  const targetIntervals = 4;
  const roughStep = spanPhp / targetIntervals;

  const mag = 10 ** Math.floor(Math.log10(Math.max(roughStep, 1e-6)));
  const normalized = roughStep / mag;
  let niceFactor = 10;
  if (normalized <= 1) niceFactor = 1;
  else if (normalized <= 2) niceFactor = 2;
  else if (normalized <= 2.5) niceFactor = 2.5;
  else if (normalized <= 5) niceFactor = 5;

  // Keep ticks at least ₱1 apart so small pilot amounts stay whole numbers.
  const stepPhp = Math.max(1, niceFactor * mag);
  const niceMinPhp = minPhp < 0 ? Math.floor(minPhp / stepPhp) * stepPhp : 0;
  const niceMaxPhp = maxPhp > 0 ? Math.ceil(maxPhp / stepPhp) * stepPhp : 0;

  const ticks: number[] = [];
  // Guard against floating-point drift on step addition.
  const count = Math.round((niceMaxPhp - niceMinPhp) / stepPhp);
  for (let i = 0; i <= count; i++) {
    ticks.push(Math.round((niceMinPhp + i * stepPhp) * 100));
  }

  return {
    domain: [Math.round(niceMinPhp * 100), Math.round(niceMaxPhp * 100)],
    ticks,
  };
}
