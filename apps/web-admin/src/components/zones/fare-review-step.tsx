"use client";

import { useId } from "react";

import { peso } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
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
 * The parent owns the state; this only renders it.
 */
export function FareReviewStep({
  zoneName,
  rules,
  rows,
  warnings,
  reason,
  confirmText,
  onConfirmTextChange,
  onBack,
  onCancel,
  onSave,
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
  onBack: () => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  error: string | null;
  /** Set when the fare changed since this change was started: begin again from the latest one. */
  onStartAgain?: () => void;
}) {
  const confirmId = useId();
  // Same rule as `admin_set_zone_fare`: trimmed, case-sensitive.
  const matches = confirmText.trim() === zoneName;
  const mismatch = confirmText.trim() !== "" && !matches;

  return (
    <div className="space-y-4">
      <h3 data-step-heading tabIndex={-1} className="text-xs font-semibold uppercase tracking-wide text-ink-muted outline-none">
        Step 2 of 3 · Review the change
      </h3>

      {warnings.length > 0 ? (
        <Notice tone="danger" title="Check before you save">
          <ul className="list-disc space-y-0.5 pl-4">
            {warnings.map((w) => (
              <li key={w}>{fareWarningText[w]}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      <TableFrame minWidth={520} label="Fare rules, now and after the change" className="mt-0">
        <thead className={tableHead}>
          <tr>
            <th scope="col">Rule</th>
            <th scope="col">Now</th>
            <th scope="col">After saving</th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {rules.map((rule) => (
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

      <TableFrame minWidth={520} label="Delivery fee by distance, now and after the change" className="mt-0">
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

      <div className="rounded-2xl bg-surface-muted/60 p-3 text-xs">
        <p className="font-semibold text-ink">Reason</p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-ink-muted">{reason.trim()}</p>
      </div>

      <div>
        <Button variant="outline" size="sm" onClick={onBack} disabled={saving}>
          Back to edit
        </Button>
      </div>

      <div className="space-y-2 border-t border-line pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Step 3 of 3 · Confirm</h3>
        <label htmlFor={confirmId} className="block text-xs font-semibold text-ink">
          Type <span className="rounded bg-surface-muted px-1 font-mono">{zoneName}</span> to confirm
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
          className={
            "h-10 w-full rounded-xl border border-transparent bg-surface-muted px-3 text-sm text-ink shadow-well outline-none " +
            "transition duration-fast focus:border-info focus:bg-surface-card focus:shadow-none focus:ring-4 focus:ring-info/15 " +
            "aria-[invalid=true]:border-danger"
          }
        />
        <p id={`${confirmId}-hint`} className="text-[11px] text-ink-muted">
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

      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button variant="accent" disabled={!matches || saving} loading={saving} loadingLabel="Saving…" onClick={onSave}>
          Save new fare
        </Button>
      </div>
    </div>
  );
}
