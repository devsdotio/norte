import { errandStatusLabel, pinLabel, type LatLng, type RequestKind } from "@norte/shared";

import { reviewPinReportAction } from "@/app/(admin)/errands/actions";
import type { PinReportRow } from "@/lib/admin/pin-reports";
import { when } from "@/components/credit/money";
import { Bike, MapPin, MapPinOff, Package, Store } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Person, Phone, cellLink } from "@/components/ui/details";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { CustomerLink } from "./errands-table";
import { ReportReviewControl } from "./report-review-control";

function mapLink(point: LatLng): string {
  return `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=18/${point.lat}/${point.lng}`;
}

/**
 * "Pin was wrong" reports from riders (ADR-031). The fee stayed as quoted; ops
 * checks the pin against where the rider was, follows up, and marks it reviewed.
 * Customers with repeated reports are flagged.
 */
export function PinReportsTable({ rows }: { rows: PinReportRow[] }) {
  return (
    <TableFrame minWidth={980} label="Wrong-pin reports">
      <thead className={tableHead}>
        <tr>
          <th>Reported</th>
          <th>Pin</th>
          <th>Rider</th>
          <th>Customer</th>
          <th>Rider&apos;s note</th>
          <th>Map</th>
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
              <span className="block text-xs">
                while {errandStatusLabel[row.jobStatus as keyof typeof errandStatusLabel] ?? row.jobStatus}
              </span>
            </td>
            <td>
              <Badge tone="warning" icon={row.pin === "pickup" ? (row.kind === "pabili" ? Store : Package) : MapPin}>
                {pinLabel(row.pin, row.kind as RequestKind)}
              </Badge>
              <span className="mt-1 block text-xs text-ink-muted">
                {row.pin === "pickup" ? (row.pickupHint ?? "Store") : row.dropoffLandmark}
              </span>
            </td>
            <td>
              <Person avatar name={row.riderName} phone={row.riderPhone} />
            </td>
            <td>
              <CustomerLink id={row.customerId} name={row.customerName} />
              <Phone value={row.customerPhone} />
              {row.customerFlagged ? (
                <Badge tone="danger" icon={MapPinOff} className="mt-1">
                  {row.customerReportCount} reports · review
                </Badge>
              ) : null}
            </td>
            <td className="max-w-[16rem] text-ink-muted">{row.note ?? <span className="text-ink-subtle">No note</span>}</td>
            <td className="text-xs">
              {row.pinPoint ? (
                <a className={cn(cellLink, "flex w-fit py-0.5")} href={mapLink(row.pinPoint)} target="_blank" rel="noreferrer">
                  <MapPin aria-hidden />
                  Customer&apos;s pin
                </a>
              ) : null}
              {row.riderPoint ? (
                <a className={cn(cellLink, "flex w-fit py-0.5")} href={mapLink(row.riderPoint)} target="_blank" rel="noreferrer">
                  <Bike aria-hidden />
                  Rider{row.riderPointAt ? ` (${when(row.riderPointAt)})` : ""}
                </a>
              ) : (
                <span className="block text-ink-subtle">No rider location</span>
              )}
            </td>
            <td className={rowActions}>
              <ReportReviewControl
                reportId={row.id}
                summary={`${pinLabel(row.pin, row.kind as RequestKind)} · reported by ${row.riderName}`}
                action={reviewPinReportAction}
                placeholder="e.g. Called the customer; they fixed their saved pin"
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
