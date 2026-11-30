"use client";

import { approveRiderKyc, rejectRiderKyc, revertRiderKyc } from "@/app/(admin)/kyc/actions";
import { KycStatus } from "@norte/shared";
import type { KycDocumentLink } from "@/lib/admin/kyc-documents";
import type { KycQueueRow } from "@/lib/admin/kyc";
import { VehicleTier } from "@norte/shared";
import { Check, ExternalLink, Loader2, RotateCcw, X } from "lucide-react";
import { useState, useTransition } from "react";

const statusBadgeClass: Record<string, string> = {
  [KycStatus.Pending]: "bg-amber-100 text-amber-800",
  [KycStatus.Resubmit]: "bg-orange-100 text-orange-800",
  [KycStatus.Rejected]: "bg-red-100 text-red-800",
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
}: {
  rows: KycQueueRow[];
  documentsByRider: Map<string, KycDocumentLink[]>;
}) {
  if (rows.length === 0) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
        No riders in the queue. New signups with a rider profile appear here.
      </div>
    );
  }

  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-surface-muted">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-surface-muted/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Rider</th>
            <th className="px-4 py-3">Tier</th>
            <th className="px-4 py-3">Status</th>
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
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function KycQueueRowActions({
  row,
  documents,
}: {
  row: KycQueueRow;
  documents: KycDocumentLink[];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const isRejected = row.kycStatus === KycStatus.Rejected;

  const run = (action: "approve" | "reject" | "revert") => {
    setError(null);
    startTransition(async () => {
      try {
        if (action === "approve") {
          await approveRiderKyc(row.profileId);
        } else if (action === "revert") {
          await revertRiderKyc(row.profileId);
        } else {
          await rejectRiderKyc(row.profileId);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Action failed");
      }
    });
  };

  const submitted = new Date(row.createdAt).toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <tr className="text-brand-navy">
      <td className="px-4 py-3">
        <p className="font-semibold">{row.displayName}</p>
        <p className="text-xs text-slate-500">{row.phone ?? "No phone on profile"}</p>
        {error && <p className="mt-1 text-xs text-service-pabili">{error}</p>}
      </td>
      <td className="px-4 py-3 text-slate-600">{tierLabel[row.vehicleTier] ?? `Tier ${row.vehicleTier}`}</td>
      <td className="px-4 py-3">
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadgeClass[row.kycStatus] ?? "bg-slate-100 text-slate-700"}`}
        >
          {row.kycStatus}
        </span>
      </td>
      <td className="px-4 py-3">
        {documents.length === 0 ? (
          <span className="text-xs text-slate-400">No uploads yet</span>
        ) : (
          <ul className="flex flex-col gap-2">
            {documents.map((doc) => {
              const isImage =
                doc.mimeType.startsWith("image/") || doc.mimeType === "text/plain";
              return (
                <li key={doc.kind}>
                  <a
                    href={doc.viewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-cobalt hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {doc.label}
                  </a>
                  {isImage ? (
                    <a href={doc.viewUrl} target="_blank" rel="noopener noreferrer" className="mt-1 block">
                      {/* eslint-disable-next-line @next/next/no-img-element -- admin KYC preview via same-origin proxy */}
                      <img
                        src={doc.viewUrl}
                        alt={doc.label}
                        className="max-h-28 w-auto rounded-lg border border-slate-200 object-contain"
                      />
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </td>
      <td className="px-4 py-3 text-slate-600">{submitted}</td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap justify-end gap-2">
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
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={() => run("reject")}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
              Reject
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => run("approve")}
            className="inline-flex items-center gap-1 rounded-xl bg-brand-teal px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Approve
          </button>
        </div>
      </td>
    </tr>
  );
}