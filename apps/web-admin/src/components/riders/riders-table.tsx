import {
  PHASE1_BOGO,
  centavosToPhp,
  isAdverseKycEvent,
  kycEventTitle,
  kycStatusTone,
  toneFor,
} from "@norte/shared";
import { Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";

import { CreditAdjustControl } from "@/components/credit/credit-adjust-control";
import type { CreditBalance } from "@/lib/admin/credit";
import type { RiderEventRow, RiderListRow } from "@/lib/admin/riders";

import { RiderStatusControl } from "./rider-status-control";

/** Online needs a location under 5 minutes old, as matching does (ADR-032). */
function PresenceBadge({ presence }: { presence: RiderListRow["presence"] }) {
  if (presence === "online") return <Badge tone="success">Online</Badge>;
  if (presence === "offline") return <Badge tone="neutral">Offline</Badge>;
  return (
    <div>
      <Badge tone="warning">No location</Badge>
      <p className="mt-1 max-w-[12rem] text-xs text-ink-muted">
        Marked online, but no location for over 5 minutes, so it gets no jobs.
      </p>
    </div>
  );
}

const tierLabel: Record<number, string> = {
  1: "Micro",
  2: "Moto",
  3: "Local utility",
  4: "Four wheel",
};

function peso(centavos: number): string {
  return `₱${centavosToPhp(centavos).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

/** Collapsible remark history (rider_kyc_events), newest first. */
function History({ events }: { events: RiderEventRow[] }) {
  if (events.length === 0) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer select-none rounded-md py-1 text-ink-muted hover:text-ink">
        History ({events.length})
      </summary>
      <ol className="mt-1.5 space-y-1.5 border-l border-line pl-3">
        {events.map((item) => (
          <li key={item.id}>
            <p
              className={
                isAdverseKycEvent(item.event)
                  ? "font-semibold text-danger"
                  : "font-semibold text-ink"
              }
            >
              {kycEventTitle(item.event, item.documentKind)}
            </p>
            <p className="text-ink-muted">{when(item.createdAt)}</p>
            {item.note ? <p className="text-ink-muted">“{item.note}”</p> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

function services(row: RiderListRow): string {
  const enabled = [
    row.pabiliEnabled ? "Pabili" : null,
    row.padeliverEnabled ? "Padeliver" : null,
  ].filter(Boolean);
  return enabled.length > 0 ? enabled.join(" + ") : "None";
}

/** Commission credit (ADR-028): what's free, what's held for active jobs, and the adjust control. */
function Credit({
  row,
  balance,
  minOnlineCentavos,
}: {
  row: RiderListRow;
  balance: CreditBalance | undefined;
  minOnlineCentavos: number | null;
}) {
  if (!balance) return <span className="text-ink-muted">—</span>;
  const low = minOnlineCentavos != null && balance.availableCentavos < minOnlineCentavos;
  return (
    <>
      <p className={low ? "font-semibold text-danger" : "font-semibold"}>{peso(balance.availableCentavos)}</p>
      {balance.heldCentavos > 0 ? (
        <p className="text-xs text-ink-muted">{peso(balance.heldCentavos)} held</p>
      ) : null}
      {low ? <p className="text-xs text-ink-muted">Below the minimum to go online</p> : null}
      <CreditAdjustControl riderId={row.id} riderName={row.name} />
    </>
  );
}

export function RidersTable({
  rows,
  credit,
  minOnlineCentavos,
}: {
  rows: RiderListRow[];
  /** Missing when credit couldn't be loaded; the column then shows a dash. */
  credit?: Map<string, CreditBalance>;
  minOnlineCentavos?: number | null;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState icon={Users} title="No rider profiles yet">
        Riders appear here after onboarding.
      </EmptyState>
    );
  }

  return (
    <TableFrame minWidth={1200} label="Riders">
        <thead className={tableHead}>
          <tr>
            <th>Rider</th>
            <th>Tier</th>
            <th>KYC</th>
            <th>Status</th>
            <th>Services</th>
            <th>Declared</th>
            <th>Reserved</th>
            <th>Available</th>
            <th>Credit</th>
            <th>Last ping</th>
            <th className="text-right">Account</th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <p className="font-semibold">{row.name}</p>
                <p className="text-xs text-ink-muted">{row.phone ?? "—"}</p>
                <History events={row.events} />
              </td>
              <td className="text-ink-muted">
                {tierLabel[row.vehicleTier] ?? `Tier ${row.vehicleTier}`}
              </td>
              <td>
                <Badge tone={toneFor(kycStatusTone, row.kycStatus)} className="capitalize">
                  {row.kycStatus}
                </Badge>
                {row.statusNote && (row.kycStatus === "suspended" || row.kycStatus === "rejected") ? (
                  <p className="mt-1 max-w-[12rem] text-xs text-ink-muted">“{row.statusNote}”</p>
                ) : null}
                {row.kycPurgedAt ? (
                  <p className="mt-1 max-w-[12rem] text-xs text-ink-muted">
                    KYC removed {new Date(row.kycPurgedAt).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" })} after{" "}
                    {PHASE1_BOGO.kycRetentionMonthsAfterDeactivation} months; the rider must resubmit.
                  </p>
                ) : null}
              </td>
              <td>
                <PresenceBadge presence={row.presence} />
              </td>
              <td className="text-ink-muted">{services(row)}</td>
              <td className="text-ink-muted">{peso(row.declaredCentavos)}</td>
              <td className="text-ink-muted">{peso(row.reservedCentavos)}</td>
              <td className="font-semibold">{peso(row.availableCentavos)}</td>
              <td className="align-top">
                <Credit row={row} balance={credit?.get(row.id)} minOnlineCentavos={minOnlineCentavos ?? null} />
              </td>
              <td className="text-xs text-ink-muted">
                {row.lastLocationAt
                  ? new Date(row.lastLocationAt).toLocaleString("en-PH", {
                      timeZone: "Asia/Manila",
                      dateStyle: "medium",
                      timeStyle: "short",
                    })
                  : "—"}
              </td>
              <td className="align-top">
                <RiderStatusControl riderId={row.id} kycStatus={row.kycStatus} />
              </td>
            </tr>
          ))}
        </tbody>
    </TableFrame>
  );
}
