import { problemKindLabel } from "@norte/shared";

import { ImageIcon, MessageSquare, Receipt, Wallet } from "lucide-react";
import Link from "next/link";

import type { ProblemReportRow } from "@/lib/admin/problem-reports";
import type { SellerProofView } from "@/lib/admin/seller-proof-row";
import { peso, when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Person, Phone, cellLink } from "@/components/ui/details";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";

import { CustomerLink } from "./errands-table";
import { ProblemResolveControl } from "./problem-resolve-control";

/**
 * Problems customers reported with a delivered errand (F7.4). Check the receipt, the drop-off photo and the chat,
 * call the rider and the customer, then close the report with what happened. The errand stays delivered.
 */
export function ProblemReportsTable({
  rows,
  dropoffPhotos = {},
  receiptPhotos = {},
  sellerProofs = {},
}: {
  rows: ProblemReportRow[];
  dropoffPhotos?: Record<string, string>;
  receiptPhotos?: Record<string, string | null>;
  /** Padeliver seller-paid proofs by errand id (F3.4). */
  sellerProofs?: Record<string, SellerProofView>;
}) {
  return (
    <TableFrame minWidth={1040} label="Problem reports">
      <thead className={tableHead}>
        <tr>
          <th>Reported</th>
          <th>Problem</th>
          <th>Customer</th>
          <th>Rider</th>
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
              {row.deliveredAt ? <span className="block text-xs">delivered {when(row.deliveredAt)}</span> : null}
            </td>
            <td className="max-w-[20rem]">
              <Badge tone="warning">{problemKindLabel(row.kind)}</Badge>
              {row.claimedCentavos != null ? (
                <span className="mt-1 block text-xs font-semibold">Says they overpaid {peso(row.claimedCentavos)}</span>
              ) : null}
              <span className="mt-1 block text-xs text-ink-muted">&ldquo;{row.note}&rdquo;</span>
              {row.photoUrls.length > 0 ? (
                <span className="mt-1 flex flex-wrap gap-2">
                  {row.photoUrls.map((url, i) => (
                    <a key={url} className={cellLink} href={url} target="_blank" rel="noreferrer">
                      <ImageIcon aria-hidden />
                      Photo {i + 1}
                    </a>
                  ))}
                </span>
              ) : null}
            </td>
            <td>
              <CustomerLink id={row.customerId} name={row.customerName} />
              <Phone value={row.customerPhone} />
            </td>
            <td>
              <Person avatar name={row.riderName} phone={row.riderPhone} />
            </td>
            <td className="max-w-[16rem] text-xs">
              {row.description ? <span className="block">{row.description}</span> : null}
              <span className="block text-ink-muted">{row.dropoffLandmark}</span>
              {sellerProofs[row.errandId]?.note ? (
                <span className="mt-1 block">Paid the shop: &ldquo;{sellerProofs[row.errandId]?.note}&rdquo;</span>
              ) : sellerProofs[row.errandId]?.screenshotGone ? (
                <span className="mt-1 block text-ink-muted">Paid-the-shop screenshot no longer available</span>
              ) : null}
              {row.receiptGoodsCentavos != null ? (
                <span className="mt-1 block">Receipt {peso(row.receiptGoodsCentavos)}</span>
              ) : null}
              <span className="mt-1 flex flex-wrap gap-2">
                {receiptPhotos[row.errandId] ? (
                  <a className={cellLink} href={receiptPhotos[row.errandId] ?? undefined} target="_blank" rel="noreferrer">
                    <Receipt aria-hidden />
                    Receipt photo
                  </a>
                ) : null}
                {dropoffPhotos[row.errandId] ? (
                  <a className={cellLink} href={dropoffPhotos[row.errandId]} target="_blank" rel="noreferrer">
                    <ImageIcon aria-hidden />
                    Drop-off photo
                  </a>
                ) : null}
                {sellerProofs[row.errandId]?.url ? (
                  <a className={cellLink} href={sellerProofs[row.errandId]?.url ?? undefined} target="_blank" rel="noreferrer">
                    <Wallet aria-hidden />
                    Paid-the-shop screenshot
                  </a>
                ) : null}
                <Link className={cellLink} href={`/errands/${row.errandId}/chat`}>
                  <MessageSquare aria-hidden />
                  Read the chat
                </Link>
              </span>
            </td>
            <td className={rowActions}>
              <ProblemResolveControl
                reportId={row.id}
                summary={`${problemKindLabel(row.kind)} · ${row.customerName}`}
                claimedCentavos={row.claimedCentavos}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
