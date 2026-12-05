import type { CancelCaseRow } from "@/lib/admin/errands";
import { errandStatusLabel } from "@norte/shared";

import { TableFrame, tableBody, tableHead } from "@/components/ui/table";

import { CancelCaseResolveControl } from "./cancel-case-resolve-control";
import { CustomerLink, OverCapBadge, peso } from "./errands-table";

/**
 * "To settle": Pabili errands cancelled after the rider started shopping with
 * their own cash. The amount was taken off the rider's declared cash; ops
 * records what happened.
 */
export function CancelCasesTable({ rows }: { rows: CancelCaseRow[] }) {
  return (
    <TableFrame minWidth={860} label="Cancelled errands to settle">
      <thead className={tableHead}>
        <tr>
          <th>Cancelled</th>
          <th>While</th>
          <th>Rider</th>
          <th>Customer</th>
          <th>Drop-off</th>
          <th>Goods</th>
          <th className="text-right">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">
              {new Date(row.createdAt).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })}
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
              {row.receiptGoodsCentavos != null ? (
                <>
                  <span className="font-semibold">{peso(row.receiptGoodsCentavos)}</span>
                  <span className="block text-xs text-ink-muted">
                    on the receipt · budget {peso(row.budgetGoodsCentavos)}
                  </span>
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
                suggestedCentavos={row.receiptGoodsCentavos ?? row.assumedSpentCentavos}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
