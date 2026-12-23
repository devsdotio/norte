import Link from "next/link";

import { reviewMessageReportAction } from "@/app/(admin)/errands/actions";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import type { MessageReportRow } from "@/lib/admin/errand-chat";

import { ReportReviewControl } from "./report-review-control";

/** Chat messages customers and riders reported (F5.5). Read the chat, act, then mark it reviewed. */
export function MessageReportsTable({ rows }: { rows: MessageReportRow[] }) {
  return (
    <TableFrame minWidth={860} label="Reported messages">
      <thead className={tableHead}>
        <tr>
          <th>Reported</th>
          <th>Reason</th>
          <th>Message</th>
          <th>Sent by</th>
          <th>Reported by</th>
          <th className="text-right">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">
              {new Date(row.createdAt).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" })}
            </td>
            <td>
              <span className="font-semibold">{row.reason}</span>
              {row.note ? <span className="block max-w-[14rem] break-words text-xs text-ink-muted">{row.note}</span> : null}
            </td>
            <td className="max-w-[18rem]">
              <span className="line-clamp-3 break-words">{row.body ?? (row.hasPhoto ? "Photo" : "")}</span>
              {row.body && row.hasPhoto ? <span className="block text-xs text-ink-muted">with a photo</span> : null}
              <Link className="text-xs text-info-ink underline" href={`/errands/${row.errandId}/chat`}>
                Read the chat
              </Link>
            </td>
            <td>
              <span className="font-semibold">{row.reportedName}</span>
              <span className="block text-xs text-ink-muted">
                {row.reportedSide === "rider" ? "Rider" : "Customer"}
                {row.reportedPhone ? ` · ${row.reportedPhone}` : ""}
              </span>
            </td>
            <td className="text-ink-muted">{row.reporterName}</td>
            <td className="text-right">
              <ReportReviewControl
                reportId={row.id}
                action={reviewMessageReportAction}
                placeholder="e.g. Called the rider and warned them"
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
