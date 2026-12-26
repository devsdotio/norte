import { Bike, Flag, ImageIcon, MessageSquare, UserRound } from "lucide-react";
import Link from "next/link";

import { reviewMessageReportAction } from "@/app/(admin)/errands/actions";
import { when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Person, cellLink } from "@/components/ui/details";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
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
            </td>
            <td>
              <Badge tone="danger" icon={Flag}>{row.reason}</Badge>
              {row.note ? <span className="mt-1 block max-w-[14rem] break-words text-xs text-ink-muted">{row.note}</span> : null}
            </td>
            <td className="max-w-[18rem]">
              <span className="mb-1 line-clamp-3 break-words rounded-xl bg-surface px-3 py-2">{row.body ?? (row.hasPhoto ? "Photo" : "")}</span>
              {row.body && row.hasPhoto ? (
                <Badge icon={ImageIcon} className="mr-2">
                  With a photo
                </Badge>
              ) : null}
              <Link className={cellLink} href={`/errands/${row.errandId}/chat`}>
                <MessageSquare aria-hidden />
                Read the chat
              </Link>
            </td>
            <td>
              <Person name={row.reportedName} phone={row.reportedPhone} />
              <Badge tone="info" icon={row.reportedSide === "rider" ? Bike : UserRound} className="mt-1">
                {row.reportedSide === "rider" ? "Rider" : "Customer"}
              </Badge>
            </td>
            <td className="text-ink-muted">{row.reporterName}</td>
            <td className={rowActions}>
              <ReportReviewControl
                reportId={row.id}
                summary={`${row.reason} · sent by ${row.reportedName}`}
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
