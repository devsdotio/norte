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
import type { KycQueueRow } from "@/lib/admin/kyc";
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
import { AlertTriangle, Bike, Check, Clock, CornerUpLeft, ImagePlus, Phone, Maximize2, RotateCcw, ScanEye, ShieldCheck, X } from "lucide-react";
import { useMemo, useOptimistic, useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/notice";
import { ReasonField } from "@/components/ui/reason-field";
import { cn } from "@/lib/utils";

import { KycDocumentViewer, Progress, StatusDot, Thumb, type ReviewDoc } from "./kyc-document-viewer";

const tierLabel: Record<number, string> = {
  [VehicleTier.MicroMobility]: "Tier 1 · Micro",
  [VehicleTier.MotoFleet]: "Tier 2 · Moto",
  [VehicleTier.LocalUtility]: "Tier 3 · Utility",
  [VehicleTier.FourWheel]: "Tier 4 · 4-wheel",
};

type Filter = "all" | string;

/**
 * KYC review queue. One card per rider: who they are, a grid of their photos
 * (click one to open the full-screen viewer), progress, and the decision.
 * Reviews show at once (optimistic) and roll back with a message if the
 * server refuses.
 */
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
  const [filter, setFilter] = useState<Filter>("all");

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.kycStatus, (map.get(row.kycStatus) ?? 0) + 1);
    return map;
  }, [rows]);

  if (rows.length === 0) {
    return (
      <EmptyState icon={ShieldCheck} title="The queue is clear">
        Riders appear here after they submit their documents.
      </EmptyState>
    );
  }

  const visible = filter === "all" ? rows : rows.filter((row) => row.kycStatus === filter);
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "All", count: rows.length },
    ...[...counts.entries()].map(([status, count]) => ({ id: status, label: status, count })),
  ];

  return (
    <div className="mt-4">
      {filters.length > 2 ? (
        <div role="group" aria-label="Filter by status" className="mb-3 flex flex-wrap gap-2">
          {filters.map((f) => (
            <Button
              key={f.id}
              size="sm"
              variant={filter === f.id ? "blue" : "outline"}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className="capitalize"
            >
              {f.label}
              <span className={cn("rounded-full px-1.5 text-[10px] tabular-nums", filter === f.id ? "bg-white/20" : "bg-surface-muted")}>
                {f.count}
              </span>
            </Button>
          ))}
        </div>
      ) : null}

      <ul className="flex flex-col gap-3" aria-label="Riders awaiting review">
        {visible.map((row, i) => (
          <RiderReviewCard
            key={row.profileId}
            index={i}
            row={row}
            documents={documentsByRider.get(row.profileId) ?? []}
            vehicle={vehicleByRider.get(row.profileId)}
            reuse={reuseByRider.get(row.profileId) ?? []}
          />
        ))}
      </ul>
    </div>
  );
}

type DocUpdate = { kind: KycDocumentKind; status: KycDocumentReviewStatus; note: string | null };
type RiderAction = "approve" | "reject" | "revert" | "release" | "send_back";
/** Which rider decision the reason box is open for. */
type ReasonFor = "reject" | "send_back";

function RiderReviewCard({
  row,
  index,
  documents,
  vehicle,
  reuse,
}: {
  row: KycQueueRow;
  index: number;
  documents: KycDocumentLink[];
  vehicle?: RiderVehicleDetailsRow;
  reuse: KycReuseFlag[];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [viewerKind, setViewerKind] = useState<KycDocumentKind | null>(null);
  const [reasonFor, setReasonFor] = useState<ReasonFor | null>(null);
  const [riderNote, setRiderNote] = useState("");
  const [running, setRunning] = useState<RiderAction | null>(null);

  // Optimistic: a photo's new state shows at once; it settles when the server
  // answers and the page revalidates, or rolls back if the action fails.
  const [docs, applyDoc] = useOptimistic<ReviewDoc[], DocUpdate>(documents, (state, u) =>
    state.map((d) => (d.kind === u.kind ? { ...d, reviewStatus: u.status, reviewNote: u.note, saving: true } : d)),
  );
  const [status, setOptimisticStatus] = useOptimistic(row.kycStatus);

  const isRejected = status === KycStatus.Rejected;
  const isApproved = status === KycStatus.Approved;
  // Only a pending application can be sent back (F1.10); `resubmit` is already with the rider.
  const canSendBack = status === KycStatus.Pending;

  const requiredKinds = submitKycKindsForTier(row.vehicleTier as VehicleTier);
  const missing = requiredKinds.filter((k) => !docs.some((d) => d.kind === k));
  const approvedCount = docs.filter((d) => d.reviewStatus === KycDocumentReviewStatus.Approved).length;
  const rejectedCount = docs.filter((d) => d.reviewStatus === KycDocumentReviewStatus.Rejected).length;
  const notApproved = requiredKinds.filter(
    (k) => docs.find((d) => d.kind === k)?.reviewStatus !== KycDocumentReviewStatus.Approved,
  ).length;
  const firstPending = docs.find((d) => d.reviewStatus === KycDocumentReviewStatus.Pending) ?? docs[0];
  const missingLabels = missing.map((k) => kycDocumentKindLabels[k]);

  const openReason = (next: ReasonFor) => {
    setError(null);
    setReasonFor(next);
    // A send back usually means "add what's missing", so start the reason there.
    setRiderNote(
      next === "send_back" && missingLabels.length > 0
        ? `Please add your ${missingLabels.join(", ")} and submit again.`
        : "",
    );
  };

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

  const run = (action: RiderAction) => {
    setError(null);
    setRunning(action);
    startTransition(async () => {
      if (action === "approve") setOptimisticStatus(KycStatus.Approved);
      if (action === "reject") setOptimisticStatus(KycStatus.Rejected);
      if (action === "revert") setOptimisticStatus(KycStatus.Pending);
      if (action === "send_back") setOptimisticStatus(KycStatus.Resubmit);
      const result =
        action === "approve"
          ? await approveRiderKyc(row.profileId, row.submittedAt)
          : action === "send_back"
            ? await sendBackRiderKyc(row.profileId, row.submittedAt, riderNote)
          : action === "revert"
            ? await revertRiderKyc(row.profileId, row.submittedAt)
            : action === "release"
              ? await releaseRiderClaimsAction(row.profileId)
              : await rejectRiderKyc(row.profileId, row.submittedAt, riderNote);
      setRunning(null);
      if (result.error) {
        setError(result.error);
        return;
      }
      setReasonFor(null);
      setRiderNote("");
    });
  };

  const submittedSource = row.submittedAt ?? row.createdAt;
  // A pending rider who has waited more than a day is flagged so they're seen first.
  const waitingLong = status === KycStatus.Pending && Date.now() - new Date(submittedSource).getTime() > 86_400_000;

  return (
    <li
      className={cn(
        "grid animate-rise-in gap-4 rounded-2xl bg-surface-card p-4 shadow-well transition-opacity duration-slow lg:grid-cols-[230px_minmax(0,1fr)_210px]",
        `stagger-${Math.min(index, 6)}`,
        isApproved && "opacity-60",
      )}
    >
      {/* Who */}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-base font-bold leading-tight text-ink">{row.displayName}</p>
          <Badge tone={toneFor(kycStatusTone, status)} className="capitalize">
            {isApproved && pending ? "Approving…" : status}
          </Badge>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Badge tone="info" dot={false}>
            <Bike aria-hidden className="h-3 w-3" />
            {tierLabel[row.vehicleTier] ?? `Tier ${row.vehicleTier}`}
          </Badge>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold tabular-nums text-ink">
          <Phone aria-hidden className="h-3.5 w-3.5 text-ink-muted" />
          {row.phone ? formatPhone(row.phone) : <span className="font-normal text-ink-subtle">No phone on profile</span>}
        </p>
        <p
          className={cn(
            "mt-1 flex items-center gap-1.5 text-xs",
            waitingLong ? "font-semibold text-warning" : "text-ink-muted",
          )}
          title={formatDate(submittedSource)}
          suppressHydrationWarning
        >
          <Clock aria-hidden className="h-3.5 w-3.5" />
          Submitted {timeAgo(submittedSource)}
          {waitingLong ? " · waiting over a day" : ""}
        </p>

        {row.identity ? (
          <dl className="mt-3 grid gap-2 rounded-xl bg-surface-lavender px-3 py-2.5 text-xs shadow-well">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">Legal name</dt>
              <dd className="truncate text-sm font-semibold text-ink">{row.identity.legalName}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">Born</dt>
              <dd className="font-semibold text-ink" suppressHydrationWarning>
                {formatBirthdate(row.identity.birthdate)}
                {ageFrom(row.identity.birthdate) !== null ? (
                  <span className="ml-1.5 font-normal text-ink-muted">· {ageFrom(row.identity.birthdate)} yrs</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                {row.identity.idTypeLabel}
              </dt>
              <dd className="break-all font-mono text-sm font-bold tracking-wider text-ink">{row.identity.idNumber}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-3 text-xs text-danger">No personal details. Reject with a reason so the rider can add them.</p>
        )}

        {row.statusNote ? <p className="mt-2 text-xs text-danger">Reason: {row.statusNote}</p> : null}

        {reuse.length > 0 ? (
          <div className="mt-3 rounded-xl bg-danger-soft p-2.5 text-[11px] leading-4 text-danger shadow-well">
            <p className="flex items-center gap-1 font-semibold">
              <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
              Possible duplicate account
            </p>
            <ul className="mt-1 space-y-0.5">
              {reuse.map((flag) => (
                <li key={`${flag.field}-${flag.otherRiderId}`}>
                  {flag.label} matches {flag.otherRiderName} ({flag.otherRiderStatus})
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {/* Photos */}
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-xs font-semibold text-ink">
            Photos
            <span className="ml-1.5 font-normal text-ink-muted">
              {approvedCount}/{requiredKinds.length} approved
              {rejectedCount > 0 ? ` · ${rejectedCount} rejected` : ""}
            </span>
          </p>
          <Progress value={approvedCount} total={requiredKinds.length} className="w-24" />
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
          <p className="rounded-xl bg-surface-muted px-3 py-6 text-center text-xs text-ink-subtle shadow-well">No uploads yet</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-7">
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
                <div className="flex aspect-[4/5] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line p-2 text-center text-[10px] leading-3 text-ink-subtle">
                  <ImagePlus aria-hidden className="h-4 w-4" />
                  {kycDocumentKindLabels[kind]}
                  <span className="font-semibold">Missing</span>
                </div>
              </li>
            ))}
          </ul>
        )}

        <UnitSummary vehicle={vehicle} />
      </div>

      {/* Decision */}
      <div className="flex flex-col gap-2 lg:items-stretch">
        {reasonFor && !isRejected ? (
          <div className="animate-fade-in">
            <ReasonField
              value={riderNote}
              onChange={setRiderNote}
              label={reasonFor === "send_back" ? "What should the rider change?" : "Reason for rejecting this rider"}
              placeholder={reasonFor === "send_back" ? "What to add or fix before submitting again" : "Why is this rider rejected?"}
              minChars={KYC_REJECTION_NOTE_MIN_CHARS}
              hint={
                reasonFor === "send_back"
                  ? "The rider sees this, can edit their application and submit again."
                  : "The rider sees this."
              }
            />
            <div className="mt-1.5 flex justify-end gap-1.5">
              <Button size="sm" variant="quiet" disabled={pending} onClick={() => setReasonFor(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant={reasonFor === "send_back" ? "blue" : "danger"}
                disabled={pending || riderNote.trim().length < KYC_REJECTION_NOTE_MIN_CHARS}
                loading={running === reasonFor}
                onClick={() => run(reasonFor)}
              >
                {reasonFor === "send_back" ? "Send back" : "Reject rider"}
              </Button>
            </div>
          </div>
        ) : null}

        {isRejected ? (
          <>
            <Button size="sm" variant="outline" disabled={pending} loading={running === "revert"} onClick={() => run("revert")}>
              <RotateCcw aria-hidden />
              Undo reject
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              loading={running === "release"}
              title="Frees this application's ID, license and plate numbers so their real owner can register."
              onClick={() => run("release")}
            >
              Release ID numbers
            </Button>
          </>
        ) : reasonFor ? null : (
          <>
            <Button
              size="sm"
              variant="accent"
              disabled={pending || notApproved > 0 || isApproved}
              loading={running === "approve"}
              loadingLabel="Approving…"
              onClick={() => run("approve")}
            >
              <Check aria-hidden />
              Approve rider
            </Button>
            {missing.length > 0 && canSendBack ? (
              <p className="text-center text-[11px] leading-snug text-warning">
                Missing: {missingLabels.join(", ")}. Send back so the rider can add {missing.length === 1 ? "it" : "them"}.
              </p>
            ) : notApproved > 0 ? (
              <p className="text-center text-[11px] leading-snug text-ink-muted">
                Approve {notApproved} more photo{notApproved === 1 ? "" : "s"} first
              </p>
            ) : null}
            {canSendBack ? (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => openReason("send_back")}>
                <CornerUpLeft aria-hidden />
                Send back
              </Button>
            ) : null}
            <Button size="sm" variant="dangerOutline" disabled={pending || isApproved} onClick={() => openReason("reject")}>
              <X aria-hidden />
              Reject rider
            </Button>
          </>
        )}

        {error ? (
          <p role="alert" className="animate-fade-in rounded-xl bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}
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
    </li>
  );
}

/** One photo in the card grid: opens the viewer; approve in one click on hover. */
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
    <div className={cn("group relative aspect-[4/5] overflow-hidden rounded-xl bg-surface-muted shadow-chip ring-2 transition-shadow duration-fast", ring)}>
      <button
        type="button"
        onClick={onOpen}
        className="absolute inset-0 block focus-visible:outline-offset-[-2px]"
        aria-label={`Open ${doc.label} (${doc.reviewStatus})`}
      >
        <Thumb doc={doc} className="transition-transform duration-base ease-out group-hover:scale-[1.04]" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-graphite/85 to-transparent px-1.5 pb-1.5 pt-5 text-left text-[10px] font-semibold leading-3 text-white">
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
          className="absolute left-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-surface-card text-success opacity-0 shadow-chip transition duration-fast hover:bg-success hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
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

function UnitSummary({ vehicle }: { vehicle?: RiderVehicleDetailsRow }) {
  if (!vehicle) {
    return <p className="mt-3 text-xs text-ink-subtle">No unit details</p>;
  }
  const items: [string, string | null][] = [
    ["Plate", vehicle.plateNumber],
    ["OR", vehicle.orNumber],
    ["CR", vehicle.crNumber],
    ["License", vehicle.licenseNumber],
    ["Expires", vehicle.licenseExpiry],
    ["Franchise", vehicle.franchiseNumber],
    ["Engine", vehicle.engineNumber],
    ["Chassis", vehicle.chassisNumber],
  ];
  const shown = items.filter(([, value], i) => i < 5 || value);
  return (
    <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-surface-lavender px-3 py-2 text-xs shadow-well">
      {shown.map(([label, value]) => (
        <div key={label} className="flex gap-1">
          <dt className="text-ink-muted">{label}</dt>
          <dd className={cn("font-semibold", value ? "text-ink" : "text-ink-subtle")}>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 639627940674 → +63 962 794 0674; anything else is shown as stored. */
function formatPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const m = /^63(\d{3})(\d{3})(\d{4})$/.exec(digits);
  return m ? `+63 ${m[1]} ${m[2]} ${m[3]}` : phone;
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

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

function timeAgo(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatDate(iso);
}
