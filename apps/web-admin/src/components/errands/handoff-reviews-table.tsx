import { errandStatusLabel, errandStatusTone, handoffProblemLabel, toneFor } from "@norte/shared";

import { DoorClosed, ImageIcon, Lock, UserCheck, UserX } from "lucide-react";

import { resolveHandoffReviewAction } from "@/app/(admin)/errands/actions";
import type { HandoffReviewRow } from "@/lib/admin/handoff-reviews";
import { when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Person, Phone, cellLink } from "@/components/ui/details";
import { statusIcon } from "@/components/ui/icons";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";

import { CustomerLink } from "./errands-table";
import { ReportReviewControl } from "./report-review-control";

const PROBLEM = {
  left_with_someone: { tone: "info", icon: UserCheck },
  customer_absent: { tone: "warning", icon: DoorClosed },
  customer_refused: { tone: "danger", icon: UserX },
} as const;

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
          <th>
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
              <Badge {...PROBLEM[row.kind]}>{handoffProblemLabel(row.kind)}</Badge>
              {row.receivedBy ? <span className="mt-1 block text-xs text-ink-muted">Received by {row.receivedBy}</span> : null}
              {row.note ? <span className="mt-1 block text-xs text-ink-muted">&ldquo;{row.note}&rdquo;</span> : null}
              {row.codeLocked ? (
                <Badge tone="warning" icon={Lock} className="mt-1">
                  Code locked: 5 wrong tries
                </Badge>
              ) : null}
            </td>
            <td>
              <Person avatar name={row.riderName} phone={row.riderPhone} />
            </td>
            <td>
              <CustomerLink id={row.customerId} name={row.customerName} />
              <Phone value={row.customerPhone} />
            </td>
            <td className="text-xs">
              <Badge tone={toneFor(errandStatusTone, row.errandStatus)} icon={statusIcon[row.errandStatus]}>
                {errandStatusLabel[row.errandStatus as keyof typeof errandStatusLabel] ?? row.errandStatus}
              </Badge>
              <span className="mt-1 block text-ink-muted">{row.dropoffLandmark}</span>
              {photoUrls[row.errandId] ? (
                <a className={cellLink} href={photoUrls[row.errandId]} target="_blank" rel="noreferrer">
                  <ImageIcon aria-hidden />
                  Drop-off photo
                </a>
              ) : null}
            </td>
            <td className={rowActions}>
              <ReportReviewControl
                reportId={row.id}
                summary={`${handoffProblemLabel(row.kind)} · ${row.customerName}`}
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
