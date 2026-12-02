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
  type KycDocumentKind,
} from "@norte/shared";
import { Check, ExternalLink, Loader2, RotateCcw, X } from "lucide-react";
import { useState, useTransition } from "react";

const statusBadgeClass: Record<string, string> = {
  [KycStatus.Pending]: "bg-amber-100 text-amber-800",
  [KycStatus.Resubmit]: "bg-orange-100 text-orange-800",
  [KycStatus.Rejected]: "bg-red-100 text-red-800",
};

const docBadgeClass: Record<KycDocumentReviewStatus, string> = {
  [KycDocumentReviewStatus.Pending]: "bg-slate-100 text-slate-600",
  [KycDocumentReviewStatus.Approved]: "bg-emerald-100 text-emerald-800",
  [KycDocumentReviewStatus.Rejected]: "bg-red-100 text-red-700",
};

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
      <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
        No riders in the queue. Riders appear here after they submit their documents.
      </div>
    );
  }

  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-surface-muted">
      <table className="w-full min-w-[1080px] text-left text-sm">
        <thead className="bg-surface-muted/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Rider</th>
            <th className="px-4 py-3">Tier</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Unit</th>
            <th className="px-4 py-3">Documents</th>
            <th className="px-4 py-3">Submitted</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-muted bg-white">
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
      </table>
    </div>
  );
}

function UnitSummary({ vehicle }: { vehicle?: RiderVehicleDetailsRow }) {
  if (!vehicle) {
    return <span className="text-xs text-slate-400">No unit details</span>;
  }

  const description = [vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(" · ");

  return (
    <div className="text-xs text-slate-600">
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
    <li className="rounded-lg border border-slate-200 p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-brand-graphite">{doc.label}</span>
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${docBadgeClass[doc.reviewStatus]}`}
        >
          {doc.reviewStatus}
        </span>
      </div>

      <a
        href={doc.viewUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-brand-blue hover:underline"
      >
        <ExternalLink className="h-3 w-3" />
        Open full size
      </a>

      {isImage ? (
        <a href={doc.viewUrl} target="_blank" rel="noopener noreferrer" className="mt-1 block">
          {/* eslint-disable-next-line @next/next/no-img-element -- admin KYC preview via same-origin proxy */}
          <img
            src={doc.viewUrl}
            alt={doc.label}
            className="max-h-24 w-auto rounded-lg border border-slate-200 object-contain"
          />
        </a>
      ) : null}

      {doc.reviewNote ? (
        <p className="mt-1 text-[11px] text-red-700">Reason: {doc.reviewNote}</p>
      ) : null}

      {readOnly ? null : rejecting ? (
        <div className="mt-2">
          <textarea
            value={note}
            onChange={(event) => onNote(event.target.value)}
            placeholder="What should the rider fix? (min 10 characters)"
            rows={2}
            className="w-full rounded-lg border border-slate-300 p-2 text-xs"
          />
          <div className="mt-1 flex gap-1">
            <button
              type="button"
              disabled={pending || note.trim().length < KYC_REJECTION_NOTE_MIN_CHARS}
              onClick={() => onReview(KycDocumentReviewStatus.Rejected, note)}
              className="rounded-lg bg-danger px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
            >
              Save rejection
            </button>
            <button
              type="button"
              onClick={onCancelReject}
              className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1 flex gap-1">
          {doc.reviewStatus !== KycDocumentReviewStatus.Approved ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => onReview(KycDocumentReviewStatus.Approved)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
            >
              <Check className="h-3 w-3" />
              Approve
            </button>
          ) : null}
          {doc.reviewStatus !== KycDocumentReviewStatus.Rejected ? (
            <button
              type="button"
              disabled={pending}
              onClick={onStartReject}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              <X className="h-3 w-3" />
              Reject
            </button>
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

  const run = (action: "approve" | "reject" | "revert" | "release") => {
    setError(null);
    startTransition(async () => {
      const result =
        action === "approve"
          ? await approveRiderKyc(row.profileId, row.submittedAt)
          : action === "revert"
            ? await revertRiderKyc(row.profileId, row.submittedAt)
            : action === "release"
              ? await releaseRiderClaimsAction(row.profileId)
              : await rejectRiderKyc(row.profileId, row.submittedAt, riderNote);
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
    <tr className="align-top text-brand-graphite">
      <td className="px-4 py-3">
        <p className="font-semibold">{row.displayName}</p>
        <p className="text-xs text-slate-500">{row.phone ?? "No phone on profile"}</p>
        {row.identity ? (
          <div className="mt-2 text-xs text-slate-600">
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
          <p className="mt-2 max-w-[220px] text-xs text-red-700">Reason: {row.statusNote}</p>
        ) : null}
        {reuse.length > 0 ? (
          <div className="mt-2 max-w-[240px] rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] leading-4 text-red-800">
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
        {error && <p className="mt-1 max-w-[220px] text-xs text-danger">{error}</p>}
      </td>
      <td className="px-4 py-3 text-slate-600">
        {tierLabel[row.vehicleTier] ?? `Tier ${row.vehicleTier}`}
      </td>
      <td className="px-4 py-3">
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadgeClass[row.kycStatus] ?? "bg-slate-100 text-slate-700"}`}
        >
          {row.kycStatus}
        </span>
      </td>
      <td className="px-4 py-3">
        <UnitSummary vehicle={vehicle} />
      </td>
      <td className="px-4 py-3">
        {documents.length === 0 ? (
          <span className="text-xs text-slate-400">No uploads yet</span>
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
      <td className="px-4 py-3 text-slate-600">{submitted}</td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap justify-end gap-2">
          {rejectingRider ? (
            <div className="w-56">
              <textarea
                value={riderNote}
                onChange={(event) => setRiderNote(event.target.value)}
                placeholder={`Why is this rider rejected? (min ${KYC_REJECTION_NOTE_MIN_CHARS} characters)`}
                aria-label="Reason for rejecting this rider"
                rows={3}
                className="w-full rounded-lg border border-slate-300 p-2 text-xs"
              />
              <div className="mt-1 flex justify-end gap-1">
                <button
                  type="button"
                  disabled={pending || riderNote.trim().length < KYC_REJECTION_NOTE_MIN_CHARS}
                  onClick={() => run("reject")}
                  className="rounded-lg bg-danger px-2 py-1 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Reject rider
                </button>
                <button
                  type="button"
                  onClick={() => setRejectingRider(false)}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {isRejected ? (
            <button
              type="button"
              disabled={pending}
              title="Frees this application's ID, license and plate numbers so their real owner can register."
              onClick={() => run("release")}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Release ID numbers
            </button>
          ) : null}
          {isRejected ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => run("revert")}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              {pending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              Undo reject
            </button>
          ) : rejectingRider ? null : (
            <button
              type="button"
              disabled={pending}
              onClick={() => setRejectingRider(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
              Reject
            </button>
          )}
          {isRejected ? null : (
          <button
            type="button"
            disabled={pending}
            onClick={() => run("approve")}
            className="inline-flex items-center gap-1 rounded-xl bg-brand-coral px-3 py-1.5 text-xs font-semibold text-brand-graphite hover:opacity-90 disabled:opacity-50"
          >
            {pending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            Approve rider
          </button>
          )}
        </div>
      </td>
    </tr>
  );
}
