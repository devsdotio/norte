import type { CancelCaseRow } from "@/lib/admin/errands";
import type { ReceiptView } from "@/lib/admin/receipt-row";
import { CancelCaseKind, errandStatusLabel } from "@norte/shared";

import { TableFrame, tableBody, tableHead } from "@/components/ui/table";

import { CancelCaseResolveControl } from "./cancel-case-resolve-control";
import { CustomerLink, OverCapBadge, ReceiptPhotoLink, peso } from "./errands-table";

/**
 * "To settle": Pabili errands cancelled after the rider started shopping with
 * their own cash (the amount was taken off the rider's declared cash), and
 * Padeliver errands cancelled after "Head to pickup" (parcel custody, no
 * amounts). Ops records what happened.
 */
export function CancelCasesTable({
  rows,
  receipts = {},
}: {
  rows: CancelCaseRow[];
  /** Store receipts by errand id. */
  receipts?: Record<string, ReceiptView>;
}) {
  return (
    <TableFrame minWidth={860} label="Cancelled errands to settle">
      <thead className={tableHead}>
        <tr>
          <th>Cancelled</th>
          <th>While</th>
          <th>Rider</th>
          <th>Customer</th>
          <th>Drop-off</th>
          <th>Goods or parcel</th>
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
            <td className="text-ink-muted">
              {errandStatusLabel[row.cancelledFrom as keyof typeof errandStatusLabel] ?? row.cancelledFrom}
            </td>
            <td>
              <span className="font-semibold">{row.riderName}</span>
              {row.riderPhone ? <span className="block text-xs text-ink-muted">{row.riderPhone}</span> : null}
            </td>
            <td>
              <CustomerLink id={row.customerId} name={row.customerName} />
            </td>
            <td className="text-ink-muted">{row.dropoffLandmark}</td>
            <td>
              {row.kind === CancelCaseKind.Parcel ? (
                <>
                  <span className="font-semibold">Padeliver parcel</span>
                  <span className="block text-xs text-ink-muted">
                    {row.cancelledFrom === "picking_up"
                      ? "may be with the rider (was heading to the pickup)"
                      : "with the rider (was on the way to the customer)"}
                  </span>
                </>
              ) : row.receiptGoodsCentavos != null ? (
                <>
                  <span className="font-semibold">{peso(row.receiptGoodsCentavos)}</span>
                  <span className="block text-xs text-ink-muted">
                    on the receipt · budget {peso(row.budgetGoodsCentavos)}
                  </span>
                  <ReceiptPhotoLink url={receipts[row.errandId]?.url} label="Receipt photo" />
                </>
              ) : (
                <>
                  <span className="font-semibold">up to {peso(row.assumedSpentCentavos)}</span>
                  <span className="block text-xs text-ink-muted">budget; no receipt sent</span>
                </>
              )}
              {row.overCapConfirmedAt ? <OverCapBadge /> : null}
            </td>
            <td className="text-right">
              <CancelCaseResolveControl
                caseId={row.id}
                kind={row.kind}
                suggestedCentavos={row.receiptGoodsCentavos ?? row.assumedSpentCentavos}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
