"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";

import { monthLabel } from "@/lib/admin/finance-rows";

/**
 * Compact month navigator for the Electric Blue Finance header bar.
 * Options are ordered newest-first (matching `monthOptions()`).
 */
export function MonthPicker({ month, options }: { month: string; options: string[] }) {
  const router = useRouter();
  const currentIndex = options.indexOf(month);
  const canGoNewer = currentIndex > 0;
  const canGoOlder = currentIndex >= 0 && currentIndex < options.length - 1;

  function goTo(targetMonth: string) {
    router.push(`/finance?month=${targetMonth.slice(0, 7)}`);
  }

  return (
    <div className="inline-flex items-center rounded-2xl bg-surface-card p-1 text-ink shadow-rim">
      <button
        type="button"
        aria-label="Previous month"
        disabled={!canGoOlder}
        onClick={() => {
          const older = options[currentIndex + 1];
          if (older) goTo(older);
        }}
        className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors duration-fast hover:bg-surface-muted hover:text-ink disabled:opacity-35"
      >
        <ChevronLeft aria-hidden className="h-4 w-4" />
      </button>

      <div className="relative">
        <label htmlFor="finance-month" className="sr-only">
          Month
        </label>
        <select
          id="finance-month"
          name="month"
          value={month.slice(0, 7)}
          onChange={(e) => {
            const selected = options.find((o) => o.slice(0, 7) === e.target.value);
            if (selected) goTo(selected);
          }}
          className="h-9 cursor-pointer appearance-none rounded-xl bg-transparent pl-3 pr-8 text-sm font-semibold text-ink outline-none transition-colors duration-fast hover:bg-surface-muted focus-visible:bg-surface-muted"
        >
          {options.map((m) => (
            <option key={m} value={m.slice(0, 7)}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
        />
      </div>

      <button
        type="button"
        aria-label="Next month"
        disabled={!canGoNewer}
        onClick={() => {
          const newer = options[currentIndex - 1];
          if (newer) goTo(newer);
        }}
        className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors duration-fast hover:bg-surface-muted hover:text-ink disabled:opacity-35"
      >
        <ChevronRight aria-hidden className="h-4 w-4" />
      </button>
    </div>
  );
}
