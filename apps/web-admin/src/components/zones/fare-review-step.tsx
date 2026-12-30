"use client";

import { useId, useState } from "react";

import { peso } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import type { FareReviewRow, FareReviewWarning, FareRuleChange } from "@/lib/admin/fare-review";
import { cn } from "@/lib/utils";

/** Plain words for each review warning (F7.5). */
export const fareWarningText: Record<FareReviewWarning, string> = {
  big_change: "Some fees change by half or more. Check the fee by distance below.",
  zero_fee: "Some trips would cost ₱0 delivery. The rider would earn no delivery fee on them.",
  shorter_max_distance: "Norte would stop taking errands longer than the new longest delivery.",
};

const fee = (centavos: number | null) => (centavos == null ? "Not served" : peso(centavos));

function difference(row: FareReviewRow): string {
  if (row.oldCentavos == null && row.newCentavos == null) return "—";
  if (row.oldCentavos == null) return "Now served";
  if (row.newCentavos == null) return "No longer served";
  const diff = row.diffCentavos ?? 0;
  if (diff === 0) return "No change";
  return `${diff > 0 ? "+" : "−"}${peso(Math.abs(diff))}`;
}

/**
 * Steps 2 and 3 of a fare change: what changes, old → new, then the zone's name typed to confirm.
 * Action buttons live in the parent Modal's sticky footer so they stay visible while scrolling.
 */
export function FareReviewStep({
  zoneName,
  rules,
  rows,
  warnings,
  reason,
  confirmText,
  onConfirmTextChange,
  saving,
  error,
  onStartAgain,
}: {
  zoneName: string;
  rules: FareRuleChange[];
  rows: FareReviewRow[];
  warnings: FareReviewWarning[];
  reason: string;
  confirmText: string;
  onConfirmTextChange: (value: string) => void;
  saving: boolean;
  error: string | null;
  /** Set when the fare changed since this change was started: begin again from the latest one. */
  onStartAgain?: () => void;
}) {
  const confirmId = useId();
  const changedRules = rules.filter((r) => r.changed);
  const [showAllRules, setShowAllRules] = useState(changedRules.length === 0);
  const displayedRules = showAllRules ? rules : changedRules;

  // Same rule as `admin_set_zone_fare`: trimmed, case-sensitive.
  const matches = confirmText.trim() === zoneName;
  const mismatch = confirmText.trim() !== "" && !matches;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 data-step-heading tabIndex={-1} className="text-sm font-semibold text-ink outline-none">
          Step 2 of 3 · Review the change
        </h3>
        {changedRules.length > 0 ? (
          <div className="inline-flex rounded-xl bg-surface-muted p-0.5 shadow-rim" role="group" aria-label="Rule filter">
            <button
              type="button"
              aria-pressed={!showAllRules}
              onClick={() => setShowAllRules(false)}
              className={cn(
                "rounded-[10px] px-2.5 py-1 text-xs font-semibold transition-colors",
                !showAllRules ? "bg-surface-card text-ink shadow-rim" : "text-ink-muted hover:text-ink",
              )}
            >
              Changed only ({changedRules.length})
            </button>
            <button
              type="button"
              aria-pressed={showAllRules}
              onClick={() => setShowAllRules(true)}
              className={cn(
                "rounded-[10px] px-2.5 py-1 text-xs font-semibold transition-colors",
                showAllRules ? "bg-surface-card text-ink shadow-rim" : "text-ink-muted hover:text-ink",
              )}
            >
              All rules ({rules.length})
            </button>
          </div>
        ) : null}
      </div>

      {warnings.length > 0 ? (
        <Notice tone="danger" title="Check before you save">
          <ul className="list-disc space-y-0.5 pl-4">
            {warnings.map((w) => (
              <li key={w}>{fareWarningText[w]}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      <TableFrame minWidth={520} label="Fare rules, now and after the change" boxed>
        <thead className={tableHead}>
          <tr>
            <th scope="col">Rule</th>
            <th scope="col">Now</th>
            <th scope="col">After saving</th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {displayedRules.map((rule) => (
            <tr key={rule.label} className={cn(rule.changed && "bg-warning-soft font-semibold")}>
              <td>
                {rule.label}
                {rule.changed ? <span className="sr-only"> (changed)</span> : null}
              </td>
              <td className={cn(!rule.changed && "text-ink-muted")}>{rule.oldText}</td>
              <td>{rule.newText}</td>
            </tr>
          ))}
        </tbody>
      </TableFrame>

      <TableFrame minWidth={520} label="Delivery fee by distance, now and after the change" boxed>
        <thead className={tableHead}>
          <tr>
            <th scope="col">Distance</th>
            <th scope="col">Now</th>
            <th scope="col">After saving</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {rows.map((row) => {
            const moved = row.oldCentavos !== row.newCentavos;
            return (
              <tr key={row.km} className={cn(moved && "bg-warning-soft")}>
                <td>{row.km} km</td>
                <td className="text-ink-muted">{fee(row.oldCentavos)}</td>
                <td className={cn(moved && "font-semibold")}>{fee(row.newCentavos)}</td>
                <td className={cn(moved ? "font-semibold" : "text-ink-muted")}>{difference(row)}</td>
              </tr>
            );
          })}
        </tbody>
      </TableFrame>

      <div className="rounded-2xl bg-surface p-3.5 text-xs shadow-rim">
        <p className="font-semibold text-ink">Reason saved with this version</p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-ink-muted">{reason.trim()}</p>
      </div>

      <div className="space-y-2 border-t border-line pt-4">
        <h3 className="text-sm font-semibold text-ink">Step 3 of 3 · Confirm</h3>
        <label htmlFor={confirmId} className="block text-xs font-semibold text-ink">
          Type <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono">{zoneName}</span> to confirm
        </label>
        <input
          id={confirmId}
          value={confirmText}
          onChange={(e) => onConfirmTextChange(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          disabled={saving}
          aria-describedby={`${confirmId}-hint`}
          aria-invalid={mismatch ? true : undefined}
          className={inputClass}
        />
        <p id={`${confirmId}-hint`} className="text-xs text-ink-muted">
          {mismatch ? <span className="font-semibold text-danger">That doesn&apos;t match {zoneName} yet. </span> : null}
          The name exactly as shown, with the same capital letters. New quotes use the fare as soon as you save;
          errands already priced keep their fee.
        </p>
      </div>

      {error ? (
        <Notice
          tone="danger"
          title="Not saved"
          action={
            onStartAgain ? (
              <Button variant="outline" size="sm" onClick={onStartAgain}>
                Start again from the latest fare
              </Button>
            ) : undefined
          }
        >
          {error}
        </Notice>
      ) : null}
    </div>
  );
}
