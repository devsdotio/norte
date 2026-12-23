import { topupStatusAdminLabel } from "@norte/shared";

import { Badge } from "@/components/ui/badge";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import type { TopupRow } from "@/lib/admin/credit";

import { peso, when } from "./money";
import { TopupReviewControl } from "./topup-review-control";

function Rider({ row }: { row: TopupRow }) {
  return (
    <>
      <span className="font-semibold">{row.riderName}</span>
      {row.riderPhone ? <span className="block text-xs text-ink-muted">{row.riderPhone}</span> : null}
    </>
  );
}

/** Waiting top-ups, oldest first, each with approve / reject. */
export function PendingTopupsTable({ rows }: { rows: TopupRow[] }) {
  return (
    <TableFrame minWidth={760} label="Top-ups waiting for approval">
      <thead className={tableHead}>
        <tr>
          <th>Sent</th>
          <th>Rider</th>
          <th className="text-right">Amount</th>
          <th>GCash reference</th>
          <th className="text-right">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">{when(row.createdAt)}</td>
            <td>
              <Rider row={row} />
            </td>
            <td className="text-right font-semibold tabular-nums">{peso(row.amountCentavos)}</td>
            <td className="font-mono tabular-nums">{row.gcashReference ?? "—"}</td>
            <td className="text-right">
              <TopupReviewControl
                topupId={row.id}
                amountCentavos={row.amountCentavos}
                gcashReference={row.gcashReference}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}

/** Recently approved / rejected top-ups. */
export function ReviewedTopupsTable({ rows }: { rows: TopupRow[] }) {
  return (
    <TableFrame minWidth={760} label="Recently reviewed top-ups">
      <thead className={tableHead}>
        <tr>
          <th>Reviewed</th>
          <th>Rider</th>
          <th className="text-right">Amount</th>
          <th>GCash reference</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">{row.reviewedAt ? when(row.reviewedAt) : "—"}</td>
            <td>
              <Rider row={row} />
            </td>
            <td className="text-right tabular-nums">{peso(row.amountCentavos)}</td>
            <td className="font-mono tabular-nums">{row.gcashReference ?? "—"}</td>
            <td>
              <Badge tone={row.status === "approved" ? "success" : "danger"}>{topupStatusAdminLabel[row.status]}</Badge>
              {row.reviewNote ? <span className="mt-0.5 block text-xs text-ink-muted">“{row.reviewNote}”</span> : null}
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
