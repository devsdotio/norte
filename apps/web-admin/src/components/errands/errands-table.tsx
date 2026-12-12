import type { ErrandListRow } from "@/lib/admin/errands";
import {
  centavosToPhp,
  errandStatusLabel,
  errandStatusTone,
  isChatOpen,
  opsCanCancel,
  toneFor,
  type ErrandStatus,
} from "@norte/shared";
import { ClipboardList } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";

import { ErrandCancelControl } from "./errand-cancel-control";

export function peso(centavos: number): string {
  return `₱${centavosToPhp(centavos).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Links a customer's name to their row on the Customers page (F1.2). */
export function CustomerLink({ id, name }: { id: string; name: string }) {
  return (
    <Link
      href={`/customers?highlight=${encodeURIComponent(id)}`}
      className="font-semibold text-ink underline-offset-2 hover:text-info-ink hover:underline"
    >
      {name}
    </Link>
  );
}

/** The rider confirmed a receipt above the new-customer limit (`receipt_over_cap_confirmed_at`). */
export function OverCapBadge() {
  return (
    <Badge tone="warning" className="mt-1 flex w-fit">
      Over new-customer limit
    </Badge>
  );
}

/** The customer and rider can write to each other from the accept on; afterwards the chat stays readable. */
function hasChat(status: string): boolean {
  return isChatOpen(status) || status === "delivered" || status === "cancelled";
}

export function ErrandsTable({
  rows,
  photoUrls = {},
}: {
  rows: ErrandListRow[];
  /** Signed drop-off photo links by errand id (ADR-031). */
  photoUrls?: Record<string, string>;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState icon={ClipboardList} title="No errands yet">
        Customer requests from the mobile app appear here.
      </EmptyState>
    );
  }

  return (
    <TableFrame minWidth={980} label="Errands">
        <thead className={tableHead}>
          <tr>
            <th>Created</th>
            <th>Kind</th>
            <th>Status</th>
            <th>Customer</th>
            <th>Rider</th>
            <th>Budget</th>
            <th>Delivery</th>
            <th>Drop-off</th>
            <th className="text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="text-ink-muted">
                {new Date(row.createdAt).toLocaleString("en-PH", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </td>
              <td className="capitalize text-ink-muted">{row.kind}</td>
              <td>
                <Badge tone={toneFor(errandStatusTone, row.status)}>
                  {errandStatusLabel[row.status as keyof typeof errandStatusLabel] ?? row.status}
                </Badge>
                {photoUrls[row.id] ? (
                  <a
                    className="mt-1 block text-xs text-info-ink underline"
                    href={photoUrls[row.id]}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Drop-off photo
                  </a>
                ) : null}
              </td>
              <td>
                <CustomerLink id={row.customerId} name={row.customerName} />
              </td>
              <td className="text-ink-muted">
                {row.riderName ?? (
                  <span className="text-xs text-ink-subtle">Not assigned</span>
                )}
                {row.riderName && hasChat(row.status) ? (
                  <Link className="mt-1 block text-xs text-info-ink underline" href={`/errands/${row.id}/chat`}>
                    Chat
                  </Link>
                ) : null}
              </td>
              <td className="text-ink-muted">
                {peso(row.estimatedGoodsCentavos)}
                {row.overCapConfirmedAt ? <OverCapBadge /> : null}
              </td>
              <td className="text-ink-muted">{peso(row.deliveryFeeCentavos)}</td>
              <td className="text-ink-muted">{row.dropoffLandmark}</td>
              <td className="text-right">
                {opsCanCancel(row.status as ErrandStatus) ? (
                  <ErrandCancelControl errandId={row.id} />
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
    </TableFrame>
  );
}
