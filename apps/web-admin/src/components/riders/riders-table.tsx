import { PHASE1_BOGO, isAdverseKycEvent, kycEventTitle, kycStatusTone, toneFor } from "@norte/shared";
import {
  Bike,
  Clock,
  CreditCard,
  HandCoins,
  History,
  Lock,
  MapPinOff,
  Package,
  Phone,
  Power,
  Radio,
  ShoppingBag,
  Star,
  UserRound,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";

import { CreditAdjustControl } from "@/components/credit/credit-adjust-control";
import { peso, when } from "@/components/credit/money";
import { RatingCell, RatingHistorySection } from "@/components/ratings/rating-history";
import { Badge } from "@/components/ui/badge";
import { Avatar, Details, KeyFacts, Person, SheetSection, Timeline } from "@/components/ui/details";
import { statusIcon, vehicleIcon } from "@/components/ui/icons";
import { DetailsSheet } from "@/components/ui/modal";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import type { CreditBalance } from "@/lib/admin/credit";
import { EMPTY_RATING_SUMMARY, type RatingSummary } from "@/lib/admin/rating-history";
import type { RiderListRow } from "@/lib/admin/riders";
import { cn, formatPhone } from "@/lib/utils";

import { RiderStatusControl } from "./rider-status-control";

/** Online needs a location under 5 minutes old, as matching does (ADR-032). */
function PresenceBadge({ presence }: { presence: RiderListRow["presence"] }) {
  if (presence === "online") return <Badge tone="success" icon={Radio}>Online</Badge>;
  if (presence === "offline") return <Badge tone="neutral" icon={Power}>Offline</Badge>;
  return <Badge tone="warning" icon={MapPinOff}>No location</Badge>;
}

function KycBadge({ row }: { row: RiderListRow }) {
  return (
    <Badge tone={toneFor(kycStatusTone, row.kycStatus)} icon={statusIcon[row.kycStatus]} className="capitalize">
      {row.kycStatus}
    </Badge>
  );
}

const tierLabel: Record<number, string> = {
  1: "Micro",
  2: "Moto",
  3: "Local utility",
  4: "Four wheel",
};

function VehicleBadge({ tier }: { tier: number }) {
  return (
    <Badge tone="info" icon={vehicleIcon[tier] ?? Bike}>
      {tierLabel[tier] ?? `Tier ${tier}`}
    </Badge>
  );
}

function Services({ row }: { row: RiderListRow }) {
  if (!row.pabiliEnabled && !row.padeliverEnabled) return <span className="text-ink-muted">No services</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {row.pabiliEnabled ? (
        <Badge icon={ShoppingBag}>Shop</Badge>
      ) : null}
      {row.padeliverEnabled ? (
        <Badge icon={Package}>Delivery</Badge>
      ) : null}
    </span>
  );
}

/** Everything about one rider: what the row has no room for. */
function RiderDetails({
  row,
  balance,
  low,
  minOnlineCentavos,
  ratingSummary,
}: {
  row: RiderListRow;
  balance: CreditBalance | undefined;
  low: boolean;
  minOnlineCentavos: number | null;
  ratingSummary?: RatingSummary;
}) {
  return (
    <>
      {row.statusNote && (row.kycStatus === "suspended" || row.kycStatus === "rejected") ? (
        <Notice tone="danger" title={row.kycStatus === "suspended" ? "Why suspended" : "Why rejected"} className="mb-5">
          {row.statusNote}
        </Notice>
      ) : null}
      {row.kycPurgedAt ? (
        <Notice tone="warning" title="KYC removed" className="mb-5">
          Removed {new Date(row.kycPurgedAt).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" })} after{" "}
          {PHASE1_BOGO.kycRetentionMonthsAfterDeactivation} months; the rider must resubmit.
        </Notice>
      ) : null}
      <SheetSection icon={Wallet} title="Money">
        <KeyFacts
          items={[
            {
              icon: HandCoins,
              label: "Cash for items",
              value: peso(row.availableCentavos),
              note: `free of ${peso(row.declaredCentavos)} declared`,
            },
            balance
              ? {
                  icon: CreditCard,
                  label: "Commission credit",
                  value: peso(balance.availableCentavos),
                  note: low ? "too low to go online" : minOnlineCentavos == null ? null : "enough to go online",
                  tone: low ? "danger" : "default",
                }
              : { icon: CreditCard, label: "Commission credit", value: "—", note: "Couldn't be loaded. Refresh the page." },
          ]}
        />
        <Details
          className="mt-4"
          items={[
            ["Cash reserved for active errands", peso(row.reservedCentavos), Lock],
            ["Credit held for active errands", balance ? peso(balance.heldCentavos) : null, Lock],
            ["Credit needed to go online", minOnlineCentavos == null ? null : peso(minOnlineCentavos), Power],
          ]}
        />
      </SheetSection>
      <SheetSection icon={UserRound} title="Rider">
        <Details
          items={[
            ["Phone", row.phone ? formatPhone(row.phone) : "—", Phone],
            ["Vehicle", <VehicleBadge key="v" tier={row.vehicleTier} />, vehicleIcon[row.vehicleTier] ?? Bike],
            ["Services", <Services key="s" row={row} />, Wrench],
            ["Last seen", row.lastLocationAt ? when(row.lastLocationAt) : "—", Clock],
          ]}
        />
        {row.presence !== "online" && row.presence !== "offline" ? (
          <Notice tone="warning" className="mt-3">
            Marked online, but no location for over 5 minutes, so it gets no jobs.
          </Notice>
        ) : null}
      </SheetSection>
      <SheetSection icon={Star} title="Ratings & feedback">
        <RatingHistorySection
          summary={ratingSummary}
          mode="rider_received"
          emptyTitle="No ratings yet"
          emptyHint="Ratings customers leave after delivered errands appear here. Notes are ops-only."
        />
      </SheetSection>
      <SheetSection icon={History} title="KYC history">
        <Timeline
          items={row.events.map((item) => ({
            id: item.id,
            title: kycEventTitle(item.event, item.documentKind),
            bad: isAdverseKycEvent(item.event),
            when: when(item.createdAt),
            note: item.note,
          }))}
        />
      </SheetSection>
    </>
  );
}

export function RidersTable({
  rows,
  credit,
  minOnlineCentavos = null,
  ratings,
}: {
  rows: RiderListRow[];
  /** Missing when credit couldn't be loaded; the column then shows a dash. */
  credit?: Map<string, CreditBalance>;
  minOnlineCentavos?: number | null;
  /** Missing when ratings couldn't be loaded; the column then shows a dash. */
  ratings?: Map<string, RatingSummary>;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState icon={Users} title="No rider profiles yet">
        Riders appear here after onboarding.
      </EmptyState>
    );
  }

  return (
    <TableFrame minWidth={1080} label="Riders">
      <thead className={tableHead}>
        <tr>
          <th>Rider</th>
          <th>Vehicle</th>
          <th>KYC</th>
          <th>Status</th>
          <th className="text-right">Rating</th>
          <th className="text-right">Cash available</th>
          <th className="text-right">Credit</th>
          <th>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => {
          const balance = credit?.get(row.id);
          const low = balance != null && minOnlineCentavos != null && balance.availableCentavos < minOnlineCentavos;
          const controls = (
            <>
              {balance ? (
                <CreditAdjustControl riderId={row.id} riderName={row.name} availableCentavos={balance.availableCentavos} />
              ) : null}
              <RiderStatusControl riderId={row.id} name={row.name} kycStatus={row.kycStatus} />
            </>
          );
          return (
            <tr key={row.id}>
              <td>
                <DetailsSheet
                  trigger={<Person avatar name={row.name} phone={row.phone} />}
                  icon={<Avatar name={row.name} className="h-full w-full rounded-2xl text-sm" />}
                  title={row.name}
                  description={
                    <span className="flex flex-wrap gap-1.5">
                      <KycBadge row={row} />
                      <PresenceBadge presence={row.presence} />
                    </span>
                  }
                  footer={controls}
                >
                  <RiderDetails
                    row={row}
                    balance={balance}
                    low={low}
                    minOnlineCentavos={minOnlineCentavos}
                    ratingSummary={ratings ? (ratings.get(row.id) ?? EMPTY_RATING_SUMMARY) : undefined}
                  />
                </DetailsSheet>
              </td>
              <td className="whitespace-nowrap">
                <VehicleBadge tier={row.vehicleTier} />
                <span className="mt-1.5 block">
                  <Services row={row} />
                </span>
              </td>
              <td>
                <KycBadge row={row} />
              </td>
              <td>
                <PresenceBadge presence={row.presence} />
              </td>
              <td className="text-right">
                <RatingCell summary={ratings?.get(row.id)} />
              </td>
              <td className="text-right tabular-nums">
                <span className="font-semibold">{peso(row.availableCentavos)}</span>
                <span className="block text-xs text-ink-muted">of {peso(row.declaredCentavos)}</span>
              </td>
              <td className="text-right tabular-nums">
                {balance ? (
                  <>
                    <span className={cn("font-semibold", low && "text-danger")}>{peso(balance.availableCentavos)}</span>
                    {low ? <span className="block text-xs text-danger">too low to go online</span> : null}
                  </>
                ) : (
                  <span className="text-ink-muted">—</span>
                )}
              </td>
              <td className={rowActions}>{controls}</td>
            </tr>
          );
        })}
      </tbody>
    </TableFrame>
  );
}
