import { errandStatusLabel, handoffProblemLabel } from "@norte/shared";

import { resolveHandoffReviewAction } from "@/app/(admin)/errands/actions";
import type { HandoffReviewRow } from "@/lib/admin/handoff-reviews";
import { Badge } from "@/components/ui/badge";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";

import { CustomerLink } from "./errands-table";
import { ReportReviewControl } from "./report-review-control";

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

/**
 * Handoffs without the customer's code (spec 2026-12-19 §4.6). "Left with someone else" is already delivered: check
 * with the customer that they got it. "Not here" and "Refused" are still open errands: call both, then cancel (which
 * opens a case to settle) or let the rider try again, and close the review.
 */
export function HandoffReviewsTable({ rows, photoUrls }: { rows: HandoffReviewRow[]; photoUrls: Record<string, string> }) {
  return (
    <TableFrame minWidth={980} label="Handoff reviews">
      <thead className={tableHead}>
        <tr>
          <th>Reported</th>
          <th>What happened</th>
          <th>Rider</th>
          <th>Customer</th>
          <th>Errand</th>
          <th className="text-right">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">
              {when(row.createdAt)}
              {row.arrivedAt ? <span className="block text-xs">at the door since {when(row.arrivedAt)}</span> : null}
            </td>
            <td className="max-w-[18rem]">
              <span className="font-semibold">{handoffProblemLabel(row.kind)}</span>
              {row.receivedBy ? <span className="block text-xs text-ink-muted">Received by {row.receivedBy}</span> : null}
              {row.note ? <span className="block text-xs text-ink-muted">&ldquo;{row.note}&rdquo;</span> : null}
              {row.codeLocked ? (
                <Badge tone="warning" className="mt-1">
                  Code locked: 5 wrong tries
                </Badge>
              ) : null}
            </td>
            <td>
              <span className="font-semibold">{row.riderName}</span>
              {row.riderPhone ? <span className="block text-xs text-ink-muted">{row.riderPhone}</span> : null}
            </td>
            <td>
              <CustomerLink id={row.customerId} name={row.customerName} />
              {row.customerPhone ? <span className="block text-xs text-ink-muted">{row.customerPhone}</span> : null}
            </td>
            <td className="text-xs">
              <span className="block font-semibold">
                {errandStatusLabel[row.errandStatus as keyof typeof errandStatusLabel] ?? row.errandStatus}
              </span>
              <span className="block text-ink-muted">{row.dropoffLandmark}</span>
              {photoUrls[row.errandId] ? (
                <a className="block text-info-ink underline" href={photoUrls[row.errandId]} target="_blank" rel="noreferrer">
                  Drop-off photo
                </a>
              ) : null}
            </td>
            <td className="text-right">
              <ReportReviewControl
                reportId={row.id}
                action={resolveHandoffReviewAction}
                placeholder="e.g. Called the customer; their sister received it"
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
