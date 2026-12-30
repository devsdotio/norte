"use client";

import {
  formatRatingAverage,
  isLowRating,
  ratingSummaryVisible,
  ratingWord,
} from "@norte/shared";
import { MessageSquareText, Package, Search, ShoppingBag, Star, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { KeyFacts, Person } from "@/components/ui/details";
import { EmptyState } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import {
  ratingStarsTone,
  ratingSummaryTone,
  ratingTagInfo,
  type RatingHistoryEntry,
  type RatingSummary,
} from "@/lib/admin/rating-history";
import { cn } from "@/lib/utils";

type HistoryFilter = "all" | "low" | "notes";

function badgeToneForSummary(tone: ReturnType<typeof ratingSummaryTone>) {
  if (tone === "danger") return "danger" as const;
  if (tone === "warning") return "warning" as const;
  if (tone === "success") return "success" as const;
  return "neutral" as const;
}

function errandKindLabel(kind: string | null): string | null {
  if (kind === "pabili") return "Shop";
  if (kind === "padeliver") return "Delivery";
  return kind;
}

/** Compact rating cell for the Riders and Customers tables. */
export function RatingCell({ summary }: { summary?: RatingSummary }) {
  if (!summary || summary.count === 0 || summary.average == null) {
    return <span className="text-ink-muted">—</span>;
  }
  const tone = ratingSummaryTone(summary);
  return (
    <span className="inline-flex flex-col items-end gap-0.5 tabular-nums">
      <Badge tone={badgeToneForSummary(tone)} icon={Star}>
        {formatRatingAverage(summary.average)}
      </Badge>
      <span className="whitespace-nowrap text-xs text-ink-muted">
        {summary.count} {summary.count === 1 ? "rating" : "ratings"}
        {summary.lowCount > 0 ? (
          <span className="font-semibold text-danger"> · {summary.lowCount} low</span>
        ) : null}
      </span>
    </span>
  );
}

/** Filter chips shared by the sheet history and feed table. */
function FilterBar({
  filter,
  onChange,
  total,
  lowCount,
  notesCount,
  ariaLabel,
}: {
  filter: HistoryFilter;
  onChange: (next: HistoryFilter) => void;
  total: number;
  lowCount: number;
  notesCount: number;
  ariaLabel: string;
}) {
  const options: ReadonlyArray<{ id: HistoryFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: total },
    { id: "low", label: "Low ≤2★", count: lowCount },
    { id: "notes", label: "With notes", count: notesCount },
  ];

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap items-center rounded-xl border border-line bg-surface-muted p-1"
    >
      {options.map((option) => {
        const active = filter === option.id;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-colors duration-fast",
              active
                ? "bg-surface-card font-semibold text-ink shadow-rim"
                : "font-medium text-ink-muted hover:text-ink",
            )}
          >
            <span>{option.label}</span>
            <span className={cn("tabular-nums", option.id === "low" && option.count > 0 ? "text-danger" : "text-ink-subtle")}>
              {option.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function TagBadges({ entry }: { entry: RatingHistoryEntry }) {
  if (entry.tags.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {entry.tags.map((code) => {
        const info = ratingTagInfo(entry.raterRole, code);
        return (
          <Badge key={code} tone={info.negative ? "danger" : "neutral"}>
            {info.label}
          </Badge>
        );
      })}
    </div>
  );
}

function ErrandTag({ kind, description }: { kind: string | null; description: string | null }) {
  const label = errandKindLabel(kind);
  if (!label && !description) return null;
  const Icon = kind === "padeliver" ? Package : ShoppingBag;
  return (
    <p className="flex items-center gap-1.5 text-xs text-ink-muted">
      {label ? (
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-ink">
          <Icon aria-hidden className="h-3.5 w-3.5 text-ink-subtle" />
          {label}
        </span>
      ) : null}
      {description ? <span className="truncate">{description}</span> : null}
    </p>
  );
}

export type RatingHistoryMode = "rider_received" | "customer_received" | "customer_given";

/** Detailed rating breakdown and feedback history rendered inside a Rider or Customer detail sheet. */
export function RatingHistorySection({
  summary,
  mode,
  emptyTitle,
  emptyHint,
}: {
  /** Undefined when the ratings query failed to load. */
  summary?: RatingSummary;
  mode: RatingHistoryMode;
  emptyTitle: string;
  emptyHint: string;
}) {
  const [filter, setFilter] = useState<HistoryFilter>("all");

  const entries = useMemo(() => {
    const list = summary?.entries ?? [];
    if (filter === "low") return list.filter((entry) => isLowRating(entry.stars));
    if (filter === "notes") return list.filter((entry) => Boolean(entry.comment?.trim()));
    return list;
  }, [summary, filter]);

  if (!summary) {
    return (
      <p className="text-sm text-ink-muted">
        Couldn&apos;t load ratings right now. Refresh the page to try again.
      </p>
    );
  }

  if (summary.count === 0) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl bg-surface px-3.5 py-3 text-sm text-ink-muted">
        <Star aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-ink-subtle" />
        <div>
          <p className="font-medium text-ink">{emptyTitle}</p>
          <p className="mt-0.5 text-xs">{emptyHint}</p>
        </div>
      </div>
    );
  }

  const maxBucket = Math.max(1, ...summary.breakdown);
  const avgNote =
    mode === "rider_received" && !ratingSummaryVisible(summary.count)
      ? `${summary.count} ${summary.count === 1 ? "rating" : "ratings"} · hidden in app (< 5)`
      : `${summary.count} ${summary.count === 1 ? "rating" : "ratings"}`;

  const tone = ratingSummaryTone(summary);

  return (
    <div className="space-y-4">
      <KeyFacts
        items={[
          {
            icon: Star,
            label: mode === "customer_given" ? "Avg given" : "Average",
            value: summary.average == null ? "—" : formatRatingAverage(summary.average),
            note: avgNote,
            tone: tone === "default" ? "default" : tone,
          },
          {
            icon: TriangleAlert,
            label: "Low (≤2★)",
            value: summary.lowCount,
            note: summary.lowCount > 0 ? "check feedback" : "none",
            tone: summary.lowCount > 0 ? "danger" : "default",
          },
          {
            icon: MessageSquareText,
            label: "With notes",
            value: summary.withNotesCount,
            note: "ops-only",
          },
        ]}
      />

      {/* 5★ → 1★ distribution */}
      <ul className="space-y-1.5 rounded-xl border border-line bg-surface p-3" aria-label="Star breakdown">
        {([5, 4, 3, 2, 1] as const).map((star, index) => {
          const count = summary.breakdown[index] ?? 0;
          const pct = Math.round((count / maxBucket) * 100);
          return (
            <li key={star} className="flex items-center gap-2.5 text-xs">
              <span className="w-8 shrink-0 font-semibold tabular-nums text-ink">{star}★</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                <div
                  className={cn(
                    "h-full rounded-full",
                    star >= 4 ? "bg-info" : star === 3 ? "bg-warning" : "bg-danger",
                  )}
                  style={{ width: count > 0 ? `${Math.max(4, pct)}%` : "0%" }}
                />
              </div>
              <span className="w-6 shrink-0 text-right tabular-nums text-ink-muted">{count}</span>
            </li>
          );
        })}
      </ul>

      {/* Most repeated tags */}
      {summary.topTags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {summary.topTags.slice(0, 8).map((tag) => (
            <Badge key={tag.code} tone={tag.negative ? "danger" : "info"}>
              {tag.label} · {tag.count}
            </Badge>
          ))}
        </div>
      ) : null}

      {/* History filter & newest-first cards */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilterBar
          filter={filter}
          onChange={setFilter}
          total={summary.entries.length}
          lowCount={summary.entries.filter((e) => isLowRating(e.stars)).length}
          notesCount={summary.entries.filter((e) => Boolean(e.comment?.trim())).length}
          ariaLabel="Filter rating history"
        />
        {summary.count > summary.entries.length ? (
          <p className="text-xs text-ink-muted">
            Latest {summary.entries.length} of {summary.count}
          </p>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <p className="rounded-xl bg-surface px-3.5 py-3 text-xs text-ink-muted">
          No ratings match this filter.
        </p>
      ) : (
        <ol className="space-y-2.5">
          {entries.map((entry) => {
            const word = ratingWord(entry.stars);
            const counterpartyName = mode === "customer_given" ? entry.rateeName : entry.raterName;
            const counterpartyHref =
              mode === "rider_received"
                ? `/customers?highlight=${encodeURIComponent(entry.raterId)}`
                : `/riders?q=${encodeURIComponent(counterpartyName)}`;

            return (
              <li
                key={entry.id}
                className="space-y-2 rounded-xl border border-line bg-surface p-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={ratingStarsTone(entry.stars)} icon={Star}>
                        {entry.stars}★{word ? ` · ${word}` : ""}
                      </Badge>
                      <span className="text-xs text-ink-muted">
                        {mode === "customer_given" ? "for " : "by "}
                        <Link
                          href={counterpartyHref}
                          className="font-semibold text-ink underline-offset-2 hover:text-info-ink hover:underline"
                        >
                          {counterpartyName}
                        </Link>
                      </span>
                    </div>
                  </div>
                  <time dateTime={entry.createdAt} className="whitespace-nowrap text-xs text-ink-muted">
                    {when(entry.createdAt)}
                  </time>
                </div>

                <ErrandTag kind={entry.errandKind} description={entry.errandDescription} />
                <TagBadges entry={entry} />

                {entry.comment ? (
                  <p className="break-words rounded-lg border border-line bg-surface-card px-3 py-2 text-sm text-ink">
                    &ldquo;{entry.comment}&rdquo;
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Fleet-wide ratings & feedback feed tab for Riders or Customers. */
export function RatingsFeedTable({
  entries,
  subject,
}: {
  entries: RatingHistoryEntry[];
  subject: "rider" | "customer";
}) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [query, setQuery] = useState("");

  const lowCount = useMemo(() => entries.filter((e) => isLowRating(e.stars)).length, [entries]);
  const notesCount = useMemo(() => entries.filter((e) => Boolean(e.comment?.trim())).length, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter === "low" && !isLowRating(entry.stars)) return false;
      if (filter === "notes" && !entry.comment?.trim()) return false;
      if (!q) return true;
      const tagsText = entry.tags.map((code) => ratingTagInfo(entry.raterRole, code).label).join(" ");
      const haystack = [
        entry.rateeName,
        entry.rateePhone ?? "",
        entry.raterName,
        entry.raterPhone ?? "",
        entry.comment ?? "",
        entry.errandDescription ?? "",
        tagsText,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [entries, filter, query]);

  if (entries.length === 0) {
    return (
      <EmptyState
        art="empty"
        title={subject === "rider" ? "No rider ratings yet" : "No customer ratings yet"}
      >
        {subject === "rider"
          ? "Ratings customers leave after delivered errands appear here."
          : "Ratings riders leave after delivered errands appear here."}
      </EmptyState>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4">
        <FilterBar
          filter={filter}
          onChange={setFilter}
          total={entries.length}
          lowCount={lowCount}
          notesCount={notesCount}
          ariaLabel="Filter ratings feed"
        />
        <div className="relative w-full sm:w-72">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, tag or note…"
            aria-label="Search ratings and feedback"
            className="h-9 w-full rounded-xl border border-field bg-surface-card pl-9 pr-3 text-sm text-ink outline-none transition duration-fast placeholder:text-ink-subtle focus:border-info focus:ring-4 focus:ring-info/15"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-5 pb-5">
          <EmptyState art="iconFinding" title="No matching ratings">
            Try clearing the search or switching back to All.
          </EmptyState>
        </div>
      ) : (
        <TableFrame
          minWidth={920}
          label={subject === "rider" ? "Rider ratings and feedback" : "Customer ratings and feedback"}
        >
          <thead className={tableHead}>
            <tr>
              <th>Date</th>
              <th>{subject === "rider" ? "Rider" : "Customer"}</th>
              <th>Rated by</th>
              <th>Rating</th>
              <th>Tags &amp; feedback</th>
            </tr>
          </thead>
          <tbody className={tableBody}>
            {filtered.map((entry) => {
              const word = ratingWord(entry.stars);
              const targetHref =
                subject === "rider"
                  ? `/riders?q=${encodeURIComponent(entry.rateeName)}`
                  : `/customers?highlight=${encodeURIComponent(entry.rateeId)}`;
              const raterHref =
                subject === "rider"
                  ? `/customers?highlight=${encodeURIComponent(entry.raterId)}`
                  : `/riders?q=${encodeURIComponent(entry.raterName)}`;

              return (
                <tr key={entry.id}>
                  <td className="whitespace-nowrap text-ink-muted">{when(entry.createdAt)}</td>
                  <td>
                    <Link
                      href={targetHref}
                      className="rounded-lg outline-none hover:underline focus-visible:ring-4 focus-visible:ring-info/15"
                    >
                      <Person avatar name={entry.rateeName} phone={entry.rateePhone} />
                    </Link>
                  </td>
                  <td>
                    <Link
                      href={raterHref}
                      className="font-medium text-ink underline-offset-2 hover:text-info-ink hover:underline"
                    >
                      {entry.raterName}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap">
                    <Badge tone={ratingStarsTone(entry.stars)} icon={Star}>
                      {entry.stars}★{word ? ` · ${word}` : ""}
                    </Badge>
                  </td>
                  <td className="max-w-md space-y-1.5">
                    <ErrandTag kind={entry.errandKind} description={entry.errandDescription} />
                    <TagBadges entry={entry} />
                    {entry.comment ? (
                      <p className="break-words rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink">
                        &ldquo;{entry.comment}&rdquo;
                      </p>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableFrame>
      )}
    </div>
  );
}
