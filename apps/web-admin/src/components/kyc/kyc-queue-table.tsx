"use client";

import {
  approveRiderKyc,
  rejectRiderKyc,
  releaseRiderClaimsAction,
  revertRiderKyc,
  reviewKycDocumentAction,
} from "@/app/(admin)/kyc/actions";
import type { KycDocumentLink, RiderVehicleDetailsRow } from "@/lib/admin/kyc-documents";
import type { KycReuseFlag } from "@/lib/admin/kyc-duplicates";
import type { KycQueueRow } from "@/lib/admin/kyc";
import {
  KYC_REJECTION_NOTE_MIN_CHARS,
  KycDocumentReviewStatus,
  KycStatus,
  VehicleTier,
  kycDocumentTone,
  kycStatusTone,
  toneFor,
  type KycDocumentKind,
} from "@norte/shared";
import { Check, ExternalLink, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/notice";
import { ReasonField } from "@/components/ui/reason-field";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";

const tierLabel: Record<number, string> = {
  [VehicleTier.MicroMobility]: "Tier 1 · Micro",
  [VehicleTier.MotoFleet]: "Tier 2 · Moto",
  [VehicleTier.LocalUtility]: "Tier 3 · Utility",
  [VehicleTier.FourWheel]: "Tier 4 · 4-wheel",
};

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
  if (rows.length === 0) {
    return (
      <EmptyState icon={ShieldCheck} title="The queue is clear">
        Riders appear here after they submit their documents.
      </EmptyState>
    );
  }

  return (
    <TableFrame minWidth={1080} label="KYC queue">
        <thead className={tableHead}>
          <tr>
            <th>Rider</th>
            <th>Tier</th>
            <th>Status</th>
            <th>Unit</th>
            <th>Documents</th>
            <th>Submitted</th>
            <th className="text-right">Actions</th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {rows.map((row) => (
            <KycQueueRowActions
              key={row.profileId}
              row={row}
              documents={documentsByRider.get(row.profileId) ?? []}
              vehicle={vehicleByRider.get(row.profileId)}
              reuse={reuseByRider.get(row.profileId) ?? []}
            />
          ))}
        </tbody>
    </TableFrame>
  );
}

function UnitSummary({ vehicle }: { vehicle?: RiderVehicleDetailsRow }) {
  if (!vehicle) {
    return <span className="text-xs text-ink-subtle">No unit details</span>;
  }

  const description = [vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(" · ");

  return (
    <div className="text-xs text-ink-muted">
      <p className="font-semibold text-brand-graphite">{vehicle.plateNumber ?? "No plate"}</p>
      {description ? <p>{description}</p> : null}
      <p className="mt-1">
        OR {vehicle.orNumber ?? "—"} · CR {vehicle.crNumber ?? "—"}
      </p>
      <p>
        License {vehicle.licenseNumber ?? "—"} · exp {vehicle.licenseExpiry ?? "—"}
      </p>
      {vehicle.franchiseNumber ? <p>Franchise {vehicle.franchiseNumber}</p> : null}
      {vehicle.engineNumber ? <p>Engine {vehicle.engineNumber}</p> : null}
      {vehicle.chassisNumber ? <p>Chassis {vehicle.chassisNumber}</p> : null}
    </div>
  );
}

function DocumentReviewItem({
  doc,
  pending,
  readOnly,
  rejecting,
  note,
  onNote,
  onStartReject,
  onCancelReject,
  onReview,
}: {
  doc: KycDocumentLink;
  pending: boolean;
  readOnly: boolean;
  rejecting: boolean;
  note: string;
  onNote: (value: string) => void;
  onStartReject: () => void;
  onCancelReject: () => void;
  onReview: (status: KycDocumentReviewStatus, note?: string) => void;
}) {
  const isImage = doc.mimeType.startsWith("image/");

  return (
    <li className="rounded-xl bg-surface-card bg-sheen-light p-2.5 shadow-card">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-brand-graphite">{doc.label}</span>
        <Badge tone={toneFor(kycDocumentTone, doc.reviewStatus)} className="px-2 text-[10px] capitalize">
          {doc.reviewStatus}
        </Badge>
      </div>

      <a
        href={doc.viewUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 inline-flex min-h-6 items-center gap-1 rounded text-[11px] font-semibold text-info-ink underline-offset-2 hover:underline"
      >
        <ExternalLink aria-hidden className="h-3 w-3" />
        Open full size<span className="sr-only"> (opens in a new tab)</span>
      </a>

      {isImage ? (
        <a href={doc.viewUrl} target="_blank" rel="noopener noreferrer" className="mt-1.5 block w-fit rounded-lg" tabIndex={-1}>
          {/* eslint-disable-next-line @next/next/no-img-element -- admin KYC preview via same-origin proxy */}
          <img
            src={doc.viewUrl}
            alt={doc.label}
            loading="lazy"
            className="max-h-24 w-auto rounded-lg object-contain shadow-chip transition-transform duration-fast hover:scale-[1.02]"
          />
        </a>
      ) : null}

      {doc.reviewNote ? (
        <p className="mt-1 text-[11px] text-danger">Reason: {doc.reviewNote}</p>
      ) : null}

      {readOnly ? null : rejecting ? (
        <div className="mt-2">
          <ReasonField
            value={note}
            onChange={onNote}
            label={`Reason for rejecting ${doc.label}`}
            placeholder="What should the rider fix?"
            minChars={KYC_REJECTION_NOTE_MIN_CHARS}
            rows={2}
          />
          <div className="mt-1.5 flex gap-1.5">
            <Button
              size="sm"
              variant="danger"
              disabled={pending || note.trim().length < KYC_REJECTION_NOTE_MIN_CHARS}
              loading={pending}
              onClick={() => onReview(KycDocumentReviewStatus.Rejected, note)}
            >
              Save rejection
            </Button>
            <Button size="sm" variant="quiet" onClick={onCancelReject}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-1 flex gap-1">
          {doc.reviewStatus !== KycDocumentReviewStatus.Approved ? (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => onReview(KycDocumentReviewStatus.Approved)}
              className="text-success"
            >
              <Check aria-hidden />
              Approve
            </Button>
          ) : null}
          {doc.reviewStatus !== KycDocumentReviewStatus.Rejected ? (
            <Button size="sm" variant="dangerOutline" disabled={pending} onClick={onStartReject}>
              <X aria-hidden />
              Reject
            </Button>
          ) : null}
        </div>
      )}
    </li>
  );
}

function KycQueueRowActions({
  row,
  documents,
  vehicle,
  reuse,
}: {
  row: KycQueueRow;
  documents: KycDocumentLink[];
  vehicle?: RiderVehicleDetailsRow;
  reuse: KycReuseFlag[];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rejectingKind, setRejectingKind] = useState<KycDocumentKind | null>(null);
  const [note, setNote] = useState("");
  const [rejectingRider, setRejectingRider] = useState(false);
  const [riderNote, setRiderNote] = useState("");

  const isRejected = row.kycStatus === KycStatus.Rejected;

  // Which action is running, so only its button shows a spinner.
  const [running, setRunning] = useState<"approve" | "reject" | "revert" | "release" | null>(null);

  const run = (action: "approve" | "reject" | "revert" | "release") => {
    setError(null);
    setRunning(action);
    startTransition(async () => {
      const result =
        action === "approve"
          ? await approveRiderKyc(row.profileId, row.submittedAt)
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
      setRejectingRider(false);
      setRiderNote("");
    });
  };

  const runDocumentReview = (doc: KycDocumentLink, approve: boolean, reason?: string) => {
    setError(null);
    startTransition(async () => {
      const result = await reviewKycDocumentAction({
        riderId: row.profileId,
        kind: doc.kind,
        approve,
        note: reason ?? null,
        submittedAt: row.submittedAt,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setRejectingKind(null);
      setNote("");
    });
  };

  const submittedSource = row.submittedAt ?? row.createdAt;
  const submitted = new Date(submittedSource).toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <tr className="align-top">
      <td>
        <p className="font-semibold">{row.displayName}</p>
        <p className="text-xs text-ink-muted">{row.phone ?? "No phone on profile"}</p>
        {row.identity ? (
          <div className="mt-2 text-xs text-ink-muted">
            <p>{row.identity.legalName}</p>
            <p>Born {row.identity.birthdate}</p>
            <p>
              {row.identity.idTypeLabel}: <span className="font-semibold">{row.identity.idNumber}</span>
            </p>
          </div>
        ) : (
          <p className="mt-2 max-w-[220px] text-xs text-danger">
            No personal details. Reject with a reason so the rider can add them.
          </p>
        )}
        {row.statusNote ? (
          <p className="mt-2 max-w-[220px] text-xs text-danger">Reason: {row.statusNote}</p>
        ) : null}
        {reuse.length > 0 ? (
          <div className="mt-2 max-w-[240px] rounded-xl bg-danger-soft p-2.5 text-[11px] leading-4 text-danger shadow-well">
            <p className="font-semibold">Possible duplicate account</p>
            <ul className="mt-1 space-y-0.5">
              {reuse.map((flag) => (
                <li key={`${flag.field}-${flag.otherRiderId}`}>
                  {flag.label} matches {flag.otherRiderName} ({flag.otherRiderStatus})
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 max-w-[220px] text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}
      </td>
      <td className="text-ink-muted">
        {tierLabel[row.vehicleTier] ?? `Tier ${row.vehicleTier}`}
      </td>
      <td>
        <Badge tone={toneFor(kycStatusTone, row.kycStatus)} className="capitalize">
          {row.kycStatus}
        </Badge>
      </td>
      <td>
        <UnitSummary vehicle={vehicle} />
      </td>
      <td>
        {documents.length === 0 ? (
          <span className="text-xs text-ink-subtle">No uploads yet</span>
        ) : (
          <ul className="flex w-64 flex-col gap-2">
            {documents.map((doc) => (
              <DocumentReviewItem
                key={doc.kind}
                doc={doc}
                pending={pending}
                readOnly={isRejected}
                rejecting={rejectingKind === doc.kind}
                note={note}
                onNote={setNote}
                onStartReject={() => {
                  setRejectingKind(doc.kind);
                  setNote("");
                }}
                onCancelReject={() => {
                  setRejectingKind(null);
                  setNote("");
                }}
                onReview={(status, reason) =>
                  runDocumentReview(doc, status === KycDocumentReviewStatus.Approved, reason)
                }
              />
            ))}
          </ul>
        )}
      </td>
      <td className="text-ink-muted">{submitted}</td>
      <td>
        <div className="flex flex-wrap justify-end gap-2">
          {rejectingRider ? (
            <div className="w-56">
              <ReasonField
                value={riderNote}
                onChange={setRiderNote}
                label="Reason for rejecting this rider"
                placeholder="Why is this rider rejected?"
                minChars={KYC_REJECTION_NOTE_MIN_CHARS}
                hint="The rider sees this."
              />
              <div className="mt-1.5 flex justify-end gap-1.5">
                <Button size="sm" variant="quiet" onClick={() => setRejectingRider(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={pending || riderNote.trim().length < KYC_REJECTION_NOTE_MIN_CHARS}
                  loading={running === "reject"}
                  onClick={() => run("reject")}
                >
                  Reject rider
                </Button>
              </div>
            </div>
          ) : null}
          {isRejected ? (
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
          ) : null}
          {isRejected ? (
            <Button size="sm" variant="outline" disabled={pending} loading={running === "revert"} onClick={() => run("revert")}>
              <RotateCcw aria-hidden />
              Undo reject
            </Button>
          ) : rejectingRider ? null : (
            <Button size="sm" variant="dangerOutline" disabled={pending} onClick={() => setRejectingRider(true)}>
              <X aria-hidden />
              Reject
            </Button>
          )}
          {isRejected || rejectingRider ? null : (
            <Button size="sm" variant="accent" disabled={pending} loading={running === "approve"} onClick={() => run("approve")}>
              <Check aria-hidden />
              Approve rider
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}
