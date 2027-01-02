import { pesoFromCentavos } from "../shared/money";

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** The day that earned the most, the first of equals; null in a week with no earnings yet. */
export function bestDay(days: readonly number[]): number | null {
  const top = Math.max(0, ...days);
  return top > 0 ? days.indexOf(top) : null;
}

/** What the week's bars say, in a line: the best day, and how far today is from it. Only what was really earned. */
export function weekNote(days: readonly number[], today: number): string {
  const best = bestDay(days);
  if (best == null) return "Your first delivery this week fills the first bar.";
  const top = days[best] ?? 0;
  if (days[today] === top) return "Today is your best day this week.";
  return `${WEEKDAYS[best]} is your best day. ${pesoFromCentavos(top - (days[today] ?? 0))} more today matches it.`;
}
