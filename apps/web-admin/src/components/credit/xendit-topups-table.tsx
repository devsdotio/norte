import { centavosToPhp, topupStatusAdminLabel } from "@norte/shared";

import { Badge } from "@/components/ui/badge";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import {
  reconciliationItemLabel,
  type ReconciliationItemRow,
  type XenditTopupRow,
} from "@/lib/admin/credit";

import { peso, when } from "./money";
import { ReconciliationResolveControl } from "./reconciliation-resolve-control";
import { TopupResolveControl } from "./topup-resolve-control";
import { canCreditReview, topupStatusTone } from "./xendit-topup";

function Rider({ row }: { row: XenditTopupRow }) {
  return (
    <>
      <span className="font-semibold">{row.riderName}</span>
      {row.riderPhone ? <span className="block text-xs text-ink-muted">{row.riderPhone}</span> : null}
    </>
  );
}

function optionalPeso(centavos: number | null): string {
  return centavos === null ? "—" : peso(centavos);
}

/** The paid amount, when Xendit's differs from the request or wasn't in PHP. */
function Paid({ row }: { row: XenditTopupRow }) {
  if (row.paidAmountCentavos === null) return null;
  const otherCurrency = row.paidCurrency !== null && row.paidCurrency !== "PHP";
  if (row.paidAmountCentavos === row.amountCentavos && !otherCurrency) return null;
  return (
    <span className="block text-xs text-warning">
      paid {otherCurrency ? `${centavosToPhp(row.paidAmountCentavos).toFixed(2)} ${row.paidCurrency}` : peso(row.paidAmountCentavos)}
    </span>
  );
}

/** The latest Xendit payments, newest first (F6.3). Credited by Norte on Xendit's confirmation; nothing to approve. */
export function XenditTopupsTable({ rows }: { rows: XenditTopupRow[] }) {
  return (
    <TableFrame minWidth={860} label="Xendit payments">
      <thead className={tableHead}>
        <tr>
          <th>Started</th>
          <th>Rider</th>
          <th className="text-right">Amount</th>
          <th>Status</th>
          <th>Paid at</th>
          <th className="text-right">Xendit fee</th>
          <th>Flag</th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">{when(row.createdAt)}</td>
            <td>
              <Rider row={row} />
            </td>
            <td className="text-right tabular-nums">
              {peso(row.amountCentavos)}
              <Paid row={row} />
            </td>
            <td>
              <Badge tone={topupStatusTone(row.status)}>{topupStatusAdminLabel[row.status]}</Badge>
              {row.resolvedNote ? <span className="mt-0.5 block text-xs text-ink-muted">“{row.resolvedNote}”</span> : null}
            </td>
            <td className="text-ink-muted">{row.paidAt ? when(row.paidAt) : "—"}</td>
            <td className="text-right tabular-nums text-ink-muted">{optionalPeso(row.feeCentavos)}</td>
            <td className="max-w-56 text-xs text-ink-muted">{row.flag ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}

/** Xendit payments in review: confirmed, but with something that didn't match. Not credited until ops decides. */
export function TopupsInReviewTable({ rows }: { rows: XenditTopupRow[] }) {
  return (
    <TableFrame minWidth={860} label="Xendit payments to review">
      <thead className={tableHead}>
        <tr>
          <th>Started</th>
          <th>Rider</th>
          <th className="text-right">Amount</th>
          <th>What didn&apos;t match</th>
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
            <td className="text-right font-semibold tabular-nums">
              {peso(row.amountCentavos)}
              <Paid row={row} />
            </td>
            <td className="max-w-64 text-xs text-ink">
              {row.flag ?? "—"}
              {row.paymentRequestId ? (
                <span className="mt-0.5 block font-mono text-[11px] text-ink-muted">{row.paymentRequestId}</span>
              ) : null}
            </td>
            <td className="text-right">
              <TopupResolveControl
                topupId={row.id}
                paidAmountCentavos={row.paidAmountCentavos}
                canCredit={canCreditReview(row)}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}

/** What the reconciliation found that nobody has resolved yet. */
export function ReconciliationItemsTable({ rows }: { rows: ReconciliationItemRow[] }) {
  return (
    <TableFrame minWidth={860} label="Reconciliation findings">
      <thead className={tableHead}>
        <tr>
          <th>Found</th>
          <th>Finding</th>
          <th>Xendit payment</th>
          <th className="text-right">Xendit</th>
          <th className="text-right">Norte</th>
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
              <Badge tone="warning">{row.kind ? reconciliationItemLabel[row.kind] : row.rawKind}</Badge>
            </td>
            <td className="font-mono text-[11px] text-ink-muted">{row.paymentRequestId ?? "—"}</td>
            <td className="text-right tabular-nums">{optionalPeso(row.xenditAmountCentavos)}</td>
            <td className="text-right tabular-nums">{optionalPeso(row.norteAmountCentavos)}</td>
            <td className="text-right">
              <ReconciliationResolveControl itemId={row.id} />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
