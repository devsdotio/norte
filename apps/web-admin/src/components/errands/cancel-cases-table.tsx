import type { CancelCaseRow } from "@/lib/admin/errands";
import type { ReceiptView } from "@/lib/admin/receipt-row";
import { CancelCaseKind, errandStatusLabel } from "@norte/shared";

import { Package, Receipt, ShoppingBasket } from "lucide-react";

import { peso, when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Person } from "@/components/ui/details";
import { statusIcon } from "@/components/ui/icons";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";

import { CancelCaseResolveControl } from "./cancel-case-resolve-control";
import { CustomerLink, OverCapBadge, ReceiptPhotoLink } from "./errands-table";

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
              <Badge icon={statusIcon[row.cancelledFrom]}>
                {errandStatusLabel[row.cancelledFrom as keyof typeof errandStatusLabel] ?? row.cancelledFrom}
              </Badge>
            </td>
            <td>
              <Person avatar name={row.riderName} phone={row.riderPhone} />
            </td>
            <td>
              <CustomerLink id={row.customerId} name={row.customerName} />
            </td>
            <td className="text-ink-muted">{row.dropoffLandmark}</td>
            <td>
              {row.kind === CancelCaseKind.Parcel ? (
                <>
                  <Badge tone="warning" icon={Package}>Padeliver parcel</Badge>
                  <span className="mt-1 block text-xs text-ink-muted">
                    {row.cancelledFrom === "picking_up"
                      ? "may be with the rider (was heading to the pickup)"
                      : "with the rider (was on the way to the customer)"}
                  </span>
                </>
              ) : row.receiptGoodsCentavos != null ? (
                <>
                  <Badge tone="warning" icon={Receipt}>{peso(row.receiptGoodsCentavos)}</Badge>
                  <span className="mt-1 block text-xs text-ink-muted">
                    on the receipt · budget {peso(row.budgetGoodsCentavos)}
                  </span>
                  <ReceiptPhotoLink url={receipts[row.errandId]?.url} label="Receipt photo" />
                </>
              ) : (
                <>
                  <Badge tone="warning" icon={ShoppingBasket}>up to {peso(row.assumedSpentCentavos)}</Badge>
                  <span className="mt-1 block text-xs text-ink-muted">budget; no receipt sent</span>
                </>
              )}
              {row.overCapConfirmedAt ? <OverCapBadge /> : null}
            </td>
            <td className={rowActions}>
              <CancelCaseResolveControl
                caseId={row.id}
                kind={row.kind}
                summary={`${row.riderName} for ${row.customerName} · ${row.dropoffLandmark}`}
                suggestedCentavos={row.receiptGoodsCentavos ?? row.assumedSpentCentavos}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
