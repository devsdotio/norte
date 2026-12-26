"use client";

import {
  approveRiderKyc,
  rejectRiderKyc,
  releaseRiderClaimsAction,
  revertRiderKyc,
  reviewKycDocumentAction,
  sendBackRiderKyc,
} from "@/app/(admin)/kyc/actions";
import type { KycDocumentLink, RiderVehicleDetailsRow } from "@/lib/admin/kyc-documents";
import type { KycReuseFlag } from "@/lib/admin/kyc-duplicates";
import type { KycIdentity, KycQueueRow } from "@/lib/admin/kyc";
import {
  KYC_REJECTION_NOTE_MIN_CHARS,
  KycDocumentReviewStatus,
  KycStatus,
  VehicleTier,
  kycDocumentKindLabels,
  kycStatusTone,
  submitKycKindsForTier,
  toneFor,
  type KycDocumentKind,
} from "@norte/shared";
import {
  Bike,
  Cake,
  CalendarClock,
  Check,
  Clock,
  Copy,
  CornerUpLeft,
  CreditCard,
  FileText,
  Hash,
  IdCard,
  ImageOff,
  ImagePlus,
  Images,
  Maximize2,
  Phone,
  RectangleEllipsis,
  RotateCcw,
  ScanEye,
  ScrollText,
  ShieldCheck,
  Unlock,
  UserRound,
  Wrench,
  X,
} from "lucide-react";
import { useMemo, useOptimistic, useState, useTransition } from "react";

import { when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, Details, KeyFacts, Person, SheetSection, type DetailItem } from "@/components/ui/details";
import { statusIcon, vehicleIcon } from "@/components/ui/icons";
import { FormDialog, Modal } from "@/components/ui/modal";
import { EmptyState, Notice } from "@/components/ui/notice";
import { ReasonField } from "@/components/ui/reason-field";
import { TableCard, TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { cn, formatPhone } from "@/lib/utils";

import { KycDocumentViewer, Progress, StatusDot, Thumb, type ReviewDoc } from "./kyc-document-viewer";

const tierLabel: Record<number, string> = {
  [VehicleTier.MicroMobility]: "Tier 1 · Micro",
  [VehicleTier.MotoFleet]: "Tier 2 · Moto",
  [VehicleTier.LocalUtility]: "Tier 3 · Utility",
  [VehicleTier.FourWheel]: "Tier 4 · 4-wheel",
};

/** The numbers a decision rests on, for the row, the sheet and the confirmations. */
function progressOf(row: KycQueueRow, docs: ReviewDoc[]) {
  const required = submitKycKindsForTier(row.vehicleTier as VehicleTier);
  const isApproved = (kind: KycDocumentKind) =>
    docs.find((d) => d.kind === kind)?.reviewStatus === KycDocumentReviewStatus.Approved;
  // Required photos only: a rider may have sent extra ones.
  const approved = required.filter(isApproved).length;
  return {
    required,
    missing: required.filter((k) => !docs.some((d) => d.kind === k)),
    approved,
    rejected: docs.filter((d) => d.reviewStatus === KycDocumentReviewStatus.Rejected).length,
    notApproved: required.length - approved,
  };
}

const tierOf = (row: KycQueueRow) => tierLabel[row.vehicleTier] ?? `Tier ${row.vehicleTier}`;

/** A pending rider who has waited more than a day is flagged so they're seen first. */
function waitingLong(row: KycQueueRow): boolean {
  return (
    row.kycStatus === KycStatus.Pending &&
    Date.now() - new Date(row.submittedAt ?? row.createdAt).getTime() > 86_400_000
  );
}

/** KYC review queue: one row per rider; opening one shows everything they sent, and the decision. */
export function KycQueueTable({
  rows,
  documentsByRider,
  vehicleByRider,
  reuseByRider,
}: {
  rows: KycQueueRow[];
  documentsByRider: Map<string, KycDocumentLink[]>;
  vehicleByRider: Map<string, RiderVehicleDetailsRow>;
  reuseByRider: Map<string, KycReuseFlag[]>;
}) {
  const [filter, setFilter] = useState("all");

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.kycStatus, (map.get(row.kycStatus) ?? 0) + 1);
    return map;
  }, [rows]);

  // The last rider with the filtered status may have just been decided: show everyone again.
  const active = filter !== "all" && counts.has(filter) ? filter : "all";
  const visible = active === "all" ? rows : rows.filter((row) => row.kycStatus === active);
  const filters = [
    { id: "all", label: "All", count: rows.length },
    ...[...counts.entries()].map(([status, count]) => ({ id: status, label: status, count })),
  ];

  return (
    <TableCard
      icon={ShieldCheck}
      title="Riders awaiting review"
      description="Open a rider to check their photos against what they typed. Approve every photo, then the rider. Rejected riders stay here so a mistake can be undone."
      toolbar={
        filters.length > 2 ? (
          <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
            {filters.map((f) => (
              <Button
                key={f.id}
                size="sm"
                variant={active === f.id ? "blue" : "outline"}
                aria-pressed={active === f.id}
                onClick={() => setFilter(f.id)}
                className="capitalize"
              >
                {f.label}
                <span className={cn("rounded-full px-1.5 tabular-nums", active === f.id ? "bg-white/20" : "bg-surface-muted")}>
                  {f.count}
                </span>
              </Button>
            ))}
          </div>
        ) : null
      }
    >
      {rows.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="The queue is clear">
          Riders appear here after they submit their documents.
        </EmptyState>
      ) : (
        <TableFrame minWidth={940} label="Riders awaiting review">
          <thead className={tableHead}>
            <tr>
              <th>Rider</th>
              <th>Vehicle</th>
              <th>ID</th>
              <th>Submitted</th>
              <th>Photos approved</th>
              <th>Status</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className={tableBody}>
            {visible.map((row) => (
              <RiderRow
                key={row.profileId}
                row={row}
                documents={documentsByRider.get(row.profileId) ?? []}
                vehicle={vehicleByRider.get(row.profileId)}
                reuse={reuseByRider.get(row.profileId) ?? []}
              />
            ))}
          </tbody>
        </TableFrame>
      )}
    </TableCard>
  );
}

type RiderProps = {
  row: KycQueueRow;
  documents: KycDocumentLink[];
  vehicle?: RiderVehicleDetailsRow;
  reuse: KycReuseFlag[];
};

function StatusBadge({ row }: { row: KycQueueRow }) {
  return (
    <Badge tone={toneFor(kycStatusTone, row.kycStatus)} icon={statusIcon[row.kycStatus]} className="capitalize">
      {row.kycStatus}
    </Badge>
  );
}

function RiderRow(props: RiderProps) {
  const { row, documents, reuse } = props;
  const [open, setOpen] = useState(false);
  const { approved, required, missing } = progressOf(row, documents);
  const submitted = row.submittedAt ?? row.createdAt;
  const long = waitingLong(row);
  return (
    <tr>
      <td>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className="block text-left after:absolute after:inset-0 after:content-['']"
        >
          <Person avatar name={row.displayName} phone={row.phone} />
        </button>
        {reuse.length > 0 ? (
          <Badge tone="danger" icon={Copy} className="mt-1.5">
            Possible duplicate
          </Badge>
        ) : null}
      </td>
      <td>
        <Badge tone="info" icon={vehicleIcon[row.vehicleTier] ?? Bike}>
          {tierOf(row)}
        </Badge>
      </td>
      <td>
        {row.identity ? (
          <>
            <span className="font-mono tabular-nums">{row.identity.idNumber}</span>
            <span className="block text-xs text-ink-muted">{row.identity.idTypeLabel}</span>
          </>
        ) : (
          <Badge tone="danger">No details</Badge>
        )}
      </td>
      <td className="text-ink-muted" title={when(submitted)}>
        <span suppressHydrationWarning>{timeAgo(submitted)}</span>
        {long ? (
          <Badge tone="warning" icon={Clock} className="mt-1 flex w-fit">
            Over a day
          </Badge>
        ) : null}
      </td>
      <td>
        <span className="tabular-nums">
          {approved} of {required.length}
        </span>
        <Progress value={approved} total={required.length} className="mt-1.5 w-24" />
        {missing.length > 0 ? (
          <Badge tone="warning" icon={ImageOff} className="mt-1.5 flex w-fit">
            {missing.length} missing
          </Badge>
        ) : null}
      </td>
      <td>
        <StatusBadge row={row} />
      </td>
      <td className={rowActions}>
        <Button
          size="sm"
          variant="outline"
          aria-haspopup="dialog"
          aria-label={`Review ${row.displayName}`}
          onClick={() => setOpen(true)}
        >
          <ScanEye aria-hidden />
          Review
        </Button>
        {open ? <RiderSheet {...props} onClose={() => setOpen(false)} /> : null}
      </td>
    </tr>
  );
}

type DocUpdate = { kind: KycDocumentKind; status: KycDocumentReviewStatus; note: string | null };
type Decision = "approve" | "reject" | "send_back" | "revert" | "release";

/**
 * Everything one rider sent, and the decision. Photo reviews show at once (optimistic) and roll back with a
 * message if the server refuses; a decision about the rider is confirmed in its own dialog.
 */
function RiderSheet({ row, documents, vehicle, reuse, onClose }: RiderProps & { onClose: () => void }) {
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [viewerKind, setViewerKind] = useState<KycDocumentKind | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);

  // Optimistic: a photo's new state shows at once; it settles when the server
  // answers and the page revalidates, or rolls back if the action fails.
  const [docs, applyDoc] = useOptimistic<ReviewDoc[], DocUpdate>(documents, (state, u) =>
    state.map((d) => (d.kind === u.kind ? { ...d, reviewStatus: u.status, reviewNote: u.note, saving: true } : d)),
  );

  const isRejected = row.kycStatus === KycStatus.Rejected;
  // Only a pending application can be sent back (F1.10); `resubmit` is already with the rider.
  const canSendBack = row.kycStatus === KycStatus.Pending;
  const { required, missing, approved, rejected, notApproved } = progressOf(row, docs);
  const saving = docs.some((d) => d.saving);
  const missingLabels = missing.map((k) => kycDocumentKindLabels[k]);
  const firstPending = docs.find((d) => d.reviewStatus === KycDocumentReviewStatus.Pending) ?? docs[0];

  const reviewDoc = (doc: ReviewDoc, approve: boolean, note?: string) => {
    setError(null);
    startTransition(async () => {
      applyDoc({
        kind: doc.kind,
        status: approve ? KycDocumentReviewStatus.Approved : KycDocumentReviewStatus.Rejected,
        note: approve ? null : (note ?? null),
      });
      const result = await reviewKycDocumentAction({
        riderId: row.profileId,
        kind: doc.kind,
        approve,
        note: note ?? null,
        submittedAt: row.submittedAt,
      });
      if (result.error) setError(`${doc.label}: ${result.error}`);
    });
  };

  return (
    <Modal
      side
      size="xl"
      icon={<Avatar name={row.displayName} className="h-full w-full rounded-2xl text-sm" />}
      title={row.displayName}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge row={row} />
          <Badge tone="info" icon={vehicleIcon[row.vehicleTier] ?? Bike}>
            {tierOf(row)}
          </Badge>
        </span>
      }
      onClose={onClose}
      footer={
        isRejected ? (
          <>
            <Button variant="outline" onClick={() => setDecision("release")}>
              Release ID numbers
            </Button>
            <Button variant="outline" onClick={() => setDecision("revert")}>
              <RotateCcw aria-hidden />
              Undo reject
            </Button>
          </>
        ) : (
          <>
            <p className="mr-auto text-xs text-ink-muted">
              {missing.length > 0 && canSendBack
                ? `Missing: ${missingLabels.join(", ")}. Send back so the rider can add ${missing.length === 1 ? "it" : "them"}.`
                : notApproved > 0
                  ? `Approve ${notApproved} more photo${notApproved === 1 ? "" : "s"} first.`
                  : null}
            </p>
            <Button variant="dangerOutline" onClick={() => setDecision("reject")}>
              <X aria-hidden />
              Reject rider
            </Button>
            {canSendBack ? (
              <Button variant="outline" onClick={() => setDecision("send_back")}>
                <CornerUpLeft aria-hidden />
                Send back
              </Button>
            ) : null}
            {/* A photo still being saved may yet be refused. */}
            <Button variant="accent" disabled={notApproved > 0 || saving} onClick={() => setDecision("approve")}>
              <Check aria-hidden />
              Approve rider
            </Button>
          </>
        )
      }
    >
      {error ? (
        <Notice tone="danger" className="mb-5">
          {error}
        </Notice>
      ) : null}
      {reuse.length > 0 ? (
        <Notice tone="danger" title="Possible duplicate account" className="mb-5">
          <ul className="space-y-0.5">
            {reuse.map((flag) => (
              <li key={`${flag.field}-${flag.otherRiderId}`}>
                {flag.label} matches {flag.otherRiderName} ({flag.otherRiderStatus})
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {row.statusNote ? (
        <Notice tone="warning" title="Reason the rider was given" className="mb-5">
          {row.statusNote}
        </Notice>
      ) : null}

      <KeyFacts
        className="mb-6"
        items={[
          {
            icon: Images,
            label: "Photos approved",
            value: `${approved} of ${required.length}`,
            note: <Progress value={approved} total={required.length} className="mt-2" />,
            tone: notApproved === 0 ? "success" : "default",
          },
          {
            icon: ImageOff,
            label: "Missing or rejected",
            value: missing.length + rejected,
            note: missing.length + rejected === 0 ? "nothing to redo" : "the rider has to send these",
            tone: missing.length + rejected > 0 ? "warning" : "default",
          },
          {
            icon: Clock,
            label: "Submitted",
            value: <span suppressHydrationWarning>{timeAgo(row.submittedAt ?? row.createdAt)}</span>,
            note: when(row.submittedAt ?? row.createdAt),
            tone: waitingLong(row) ? "warning" : "default",
          },
        ]}
      />

      <SheetSection icon={Images} title="Photos">
        <div className="-mt-1 mb-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-ink-muted">Open a photo to compare it with what they typed.</p>
          {docs.length > 0 ? (
            <Button
              size="sm"
              variant="blue"
              className="ml-auto"
              onClick={() => firstPending && setViewerKind(firstPending.kind)}
            >
              <ScanEye aria-hidden />
              {isRejected ? "View photos" : "Review photos"}
            </Button>
          ) : null}
        </div>
        {docs.length === 0 ? (
          <p className="rounded-xl bg-surface-muted px-3 py-6 text-center text-sm text-ink-muted">No uploads yet</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {docs.map((doc) => (
              <li key={doc.kind}>
                <DocTile
                  doc={doc}
                  readOnly={isRejected}
                  onOpen={() => setViewerKind(doc.kind)}
                  onApprove={() => reviewDoc(doc, true)}
                />
              </li>
            ))}
            {missing.map((kind) => (
              <li key={kind}>
                <div className="flex aspect-[4/5] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line p-2 text-center text-xs text-ink-muted">
                  <ImagePlus aria-hidden className="h-4 w-4" />
                  {kycDocumentKindLabels[kind]}
                  <span className="font-semibold">Missing</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SheetSection>

      <div className="grid gap-x-10 border-t border-line pt-5 sm:grid-cols-2">
        <div>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <IdCard aria-hidden className="h-4 w-4 text-info" />
            What they typed
          </h3>
          {row.identity ? (
            <Details items={identityItems(row, row.identity)} />
          ) : (
            <p className="text-sm text-danger">No personal details. Reject with a reason so the rider can add them.</p>
          )}
        </div>
        <div className="max-sm:mt-6">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <Bike aria-hidden className="h-4 w-4 text-info" />
            Vehicle and license
          </h3>
          {vehicle ? <Details items={vehicleItems(vehicle)} /> : <p className="text-sm text-ink-muted">No unit details</p>}
        </div>
      </div>

      {viewerKind ? (
        <KycDocumentViewer
          rider={row}
          vehicle={vehicle}
          documents={docs}
          startKind={viewerKind}
          readOnly={isRejected}
          error={error}
          onReview={reviewDoc}
          onClose={() => setViewerKind(null)}
        />
      ) : null}
      {decision ? (
        <DecisionDialog
          decision={decision}
          row={row}
          vehicle={vehicle}
          duplicates={reuse.length}
          missingLabels={missingLabels}
          onClose={() => setDecision(null)}
        />
      ) : null}
    </Modal>
  );
}

/** Confirms one decision about a rider, showing what it rests on. */
function DecisionDialog({
  decision,
  row,
  vehicle,
  duplicates,
  missingLabels,
  onClose,
}: {
  decision: Decision;
  row: KycQueueRow;
  vehicle?: RiderVehicleDetailsRow;
  duplicates: number;
  missingLabels: string[];
  onClose: () => void;
}) {
  // A send back usually means "add what's missing", so start the reason there.
  const [note, setNote] = useState(
    decision === "send_back" && missingLabels.length > 0
      ? `Please add your ${missingLabels.join(", ")} and submit again.`
      : "",
  );
  const name = row.displayName;

  if (decision === "approve") {
    return (
      <FormDialog
        icon={<ShieldCheck />}
        title={`Approve ${name}?`}
        description="They can go online and take errands right away. Check this one last time."
        submitLabel="Approve rider"
        tone="accent"
        action={() => approveRiderKyc(row.profileId, row.submittedAt)}
        success={`${name} is approved.`}
        onClose={onClose}
      >
        {duplicates > 0 ? (
          <Notice tone="danger" className="mb-4">
            {duplicates} detail{duplicates === 1 ? "" : "s"} also on another rider&apos;s account.
          </Notice>
        ) : null}
        <Details
          items={[
            ...(row.identity ? identityItems(row, row.identity) : []),
            ["Vehicle", tierOf(row), vehicleIcon[row.vehicleTier] ?? Bike],
            ["Plate", vehicle?.plateNumber ?? null, RectangleEllipsis],
            ["License", vehicle?.licenseNumber ?? null, CreditCard],
            ["License expires", vehicle?.licenseExpiry ?? null, CalendarClock],
          ]}
        />
      </FormDialog>
    );
  }
  if (decision === "revert") {
    return (
      <FormDialog
        icon={<RotateCcw />}
        title={`Undo the reject for ${name}?`}
        description="Their application goes back to waiting for review."
        submitLabel="Undo reject"
        action={() => revertRiderKyc(row.profileId, row.submittedAt)}
        success={`${name} is back in review.`}
        onClose={onClose}
      />
    );
  }
  if (decision === "release") {
    return (
      <FormDialog
        icon={<Unlock />}
        title="Release these ID numbers?"
        description={`Frees the ID, license and plate numbers on ${name}'s application so their real owner can register.`}
        submitLabel="Release ID numbers"
        action={() => releaseRiderClaimsAction(row.profileId)}
        success="ID numbers released."
        onClose={onClose}
      />
    );
  }
  const sendBack = decision === "send_back";
  return (
    <FormDialog
      icon={sendBack ? <CornerUpLeft /> : <X />}
      title={sendBack ? `Send back to ${name}?` : `Reject ${name}?`}
      description={
        sendBack
          ? "They can edit their application and submit again."
          : "They can't ride for Norte. You can undo this from the queue."
      }
      submitLabel={sendBack ? "Send back" : "Reject rider"}
      tone={sendBack ? "primary" : "danger"}
      canSubmit={note.trim().length >= KYC_REJECTION_NOTE_MIN_CHARS}
      action={() =>
        sendBack
          ? sendBackRiderKyc(row.profileId, row.submittedAt, note)
          : rejectRiderKyc(row.profileId, row.submittedAt, note)
      }
      success={sendBack ? `Sent back to ${name}.` : `${name} is rejected.`}
      onClose={onClose}
    >
      <ReasonField
        value={note}
        onChange={setNote}
        label={sendBack ? "What should the rider change?" : "Reason for rejecting this rider"}
        placeholder={sendBack ? "What to add or fix before submitting again" : "Why is this rider rejected?"}
        minChars={KYC_REJECTION_NOTE_MIN_CHARS}
        hint="The rider sees this."
      />
    </FormDialog>
  );
}

function identityItems(row: KycQueueRow, identity: KycIdentity): DetailItem[] {
  const age = ageFrom(identity.birthdate);
  return [
    ["Legal name", identity.legalName, UserRound],
    ["Born", `${formatBirthdate(identity.birthdate)}${age === null ? "" : ` · ${age} yrs`}`, Cake],
    [identity.idTypeLabel, <span key="id" className="break-all font-mono">{identity.idNumber}</span>, IdCard],
    ["Phone", row.phone ? formatPhone(row.phone) : "None on profile", Phone],
  ];
}

function vehicleItems(vehicle: RiderVehicleDetailsRow): DetailItem[] {
  return [
    ["Plate", vehicle.plateNumber ?? "—", RectangleEllipsis],
    ["OR", vehicle.orNumber ?? "—", ScrollText],
    ["CR", vehicle.crNumber ?? "—", FileText],
    ["License", vehicle.licenseNumber ?? "—", CreditCard],
    ["License expires", vehicle.licenseExpiry ?? "—", CalendarClock],
    ["Franchise", vehicle.franchiseNumber, Hash],
    ["Engine", vehicle.engineNumber, Wrench],
    ["Chassis", vehicle.chassisNumber, Hash],
  ];
}

/** One photo in the grid: opens the viewer; approve in one click on hover. */
function DocTile({
  doc,
  readOnly,
  onOpen,
  onApprove,
}: {
  doc: ReviewDoc;
  readOnly: boolean;
  onOpen: () => void;
  onApprove: () => void;
}) {
  const ring =
    doc.reviewStatus === KycDocumentReviewStatus.Approved
      ? "ring-success/60"
      : doc.reviewStatus === KycDocumentReviewStatus.Rejected
        ? "ring-danger/60"
        : "ring-transparent";

  return (
    <div className={cn("group relative aspect-[4/5] overflow-hidden rounded-xl bg-surface-muted shadow-rim ring-2 transition-shadow duration-fast", ring)}>
      <button
        type="button"
        onClick={onOpen}
        className="absolute inset-0 block focus-visible:outline-offset-[-2px]"
        aria-label={`Open ${doc.label} (${doc.reviewStatus})`}
      >
        <Thumb doc={doc} className="transition-transform duration-base ease-out group-hover:scale-[1.04]" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-graphite/85 to-transparent px-1.5 pb-1.5 pt-5 text-left text-xs font-semibold leading-tight text-white">
          {doc.label}
        </span>
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-graphite/0 opacity-0 transition duration-fast group-hover:bg-graphite/25 group-hover:opacity-100">
          <Maximize2 aria-hidden className="h-5 w-5 text-white drop-shadow" />
        </span>
      </button>
      <StatusDot doc={doc} className="pointer-events-none absolute right-1.5 top-1.5" />
      {!readOnly && doc.reviewStatus === KycDocumentReviewStatus.Pending && !doc.saving ? (
        <button
          type="button"
          onClick={onApprove}
          title={`Approve ${doc.label}`}
          aria-label={`Approve ${doc.label}`}
          className="absolute left-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-surface-card text-success opacity-0 shadow-rim transition duration-fast hover:bg-success hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />
        </button>
      ) : null}
      {doc.reviewNote && doc.reviewStatus === KycDocumentReviewStatus.Rejected ? (
        <span className="sr-only">Reason: {doc.reviewNote}</span>
      ) : null}
    </div>
  );
}

/** 2003-09-28 → 28 Sep 2003 (read as a calendar date, not shifted by time zone). */
function formatBirthdate(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString("en-PH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function ageFrom(date: string): number | null {
  const born = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < born.getUTCMonth() ||
    (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

function timeAgo(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} day${days === 1 ? "" : "s"} ago`;
  return when(iso);
}
