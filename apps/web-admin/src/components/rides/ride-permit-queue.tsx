"use client";

import { manilaToday } from "@norte/shared";
import { CalendarClock, Check, ExternalLink, FileBadge, Images, ScanEye, X } from "lucide-react";
import { useId, useState } from "react";

import { reviewRidePermitAction } from "@/app/(admin)/ride-permits/actions";
import { when } from "@/components/credit/money";
import { KycImage } from "@/components/kyc/kyc-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, Details, Person, SheetSection } from "@/components/ui/details";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog, Modal } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/notice";
import { ReasonField } from "@/components/ui/reason-field";
import { TableCard, TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { RIDE_PERMIT_NOTE_MAX, RIDE_PERMIT_REJECT_NOTE_MIN, ridePermitCanApprove, rideTypeLabels } from "@/lib/admin/ride-limits";
import type { RideApplication, RidePermitQueueRider, RidePermitRow } from "@/lib/admin/rides";

/** "2027-03-31" → "31 Mar 2027"; the date is a Manila calendar day, so it is shown as written. */
function dayText(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-PH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function applicationText(app: RideApplication): string {
  if (app.type === "motorcycle") return `${rideTypeLabels.motorcycle}, 1 passenger`;
  const owner = app.isUnitOwner ? "owns the unit" : "drives for an operator";
  return `${rideTypeLabels.tricycle}, up to ${app.passengerLimit} passengers, ${owner}${app.franchiseZoneName ? `, franchised in ${app.franchiseZoneName}` : ""}`;
}

/** F4.1 — ride permits waiting for review, one row per rider; opening one shows each permit and its decision. */
export function RidePermitQueue({ riders }: { riders: RidePermitQueueRider[] }) {
  return (
    <TableCard
      icon={FileBadge}
      title="Ride permits awaiting review"
      description="Open a rider to check each permit photo against its kind and expiry. A permit expiring on a date is valid through that day in Manila. A re-uploaded permit comes back here."
    >
      {riders.length === 0 ? (
        <EmptyState icon={FileBadge} title="The queue is clear">
          Riders appear here after they upload ride permits in the app.
        </EmptyState>
      ) : (
        <TableFrame minWidth={760} label="Ride permits awaiting review">
          <thead className={tableHead}>
            <tr>
              <th>Rider</th>
              <th>Applied for</th>
              <th>Waiting</th>
              <th>Oldest upload</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className={tableBody}>
            {riders.map((rider) => (
              <RiderRow key={rider.riderId} rider={rider} />
            ))}
          </tbody>
        </TableFrame>
      )}
    </TableCard>
  );
}

function RiderRow({ rider }: { rider: RidePermitQueueRider }) {
  const [open, setOpen] = useState(false);
  const types = [...new Set(rider.permits.map((p) => p.type))];
  const oldest = rider.permits[0]?.uploadedAt;
  return (
    <tr>
      <td>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className="block text-left after:absolute after:inset-0 after:content-['']"
        >
          <Person avatar name={rider.riderName} phone={rider.riderPhone} />
        </button>
      </td>
      <td>
        <span className="flex flex-wrap gap-1.5">
          {types.map((type) => (
            <Badge key={type} tone="info">
              {rideTypeLabels[type]}
            </Badge>
          ))}
        </span>
      </td>
      <td className="tabular-nums">
        {rider.permits.length} permit{rider.permits.length === 1 ? "" : "s"}
      </td>
      <td className="text-ink-muted" suppressHydrationWarning>
        {oldest ? when(oldest) : "—"}
      </td>
      <td className={rowActions}>
        <Button
          size="sm"
          variant="outline"
          aria-haspopup="dialog"
          aria-label={`Review ${rider.riderName}`}
          onClick={() => setOpen(true)}
        >
          <ScanEye aria-hidden />
          Review
        </Button>
        {open ? <RiderSheet rider={rider} onClose={() => setOpen(false)} /> : null}
      </td>
    </tr>
  );
}

function RiderSheet({ rider, onClose }: { rider: RidePermitQueueRider; onClose: () => void }) {
  const [deciding, setDeciding] = useState<{ permit: RidePermitRow; approve: boolean } | null>(null);
  return (
    <Modal
      side
      size="xl"
      icon={<Avatar name={rider.riderName} className="h-full w-full rounded-2xl text-sm" />}
      title={rider.riderName}
      description={`${rider.permits.length} permit${rider.permits.length === 1 ? "" : "s"} waiting`}
      onClose={onClose}
    >
      {rider.applications.length > 0 ? (
        <SheetSection icon={FileBadge} title="Application">
          <ul className="space-y-1 text-sm text-ink">
            {rider.applications.map((app) => (
              <li key={app.type}>{applicationText(app)}</li>
            ))}
          </ul>
        </SheetSection>
      ) : null}
      <SheetSection icon={Images} title="Permits">
        <ul className="grid gap-4">
          {rider.permits.map((permit) => (
            <li key={permit.id} className="rounded-2xl bg-surface-muted/60 p-3">
              <div className="flex flex-wrap items-start gap-4">
                {permit.imageUrl ? (
                  <a
                    href={permit.imageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="group relative block shrink-0"
                    aria-label={`Open ${permit.label} full size`}
                  >
                    <KycImage
                      src={permit.imageUrl}
                      alt={permit.label}
                      className="h-40 w-40 rounded-xl bg-surface-card shadow-rim"
                      imgClassName="object-contain"
                    />
                    <ExternalLink
                      aria-hidden
                      className="absolute right-2 top-2 h-4 w-4 text-ink-muted opacity-0 group-hover:opacity-100"
                    />
                  </a>
                ) : (
                  <span className="flex h-40 w-40 items-center justify-center rounded-xl bg-surface-card text-xs text-ink-muted shadow-rim">
                    No image link
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{permit.label}</p>
                  <Details
                    className="mt-2"
                    items={[
                      ["Ride type", rideTypeLabels[permit.type]],
                      [
                        "Expires",
                        permit.needsExpiry ? (permit.expiresOn ? dayText(permit.expiresOn) : <Badge tone="warning">Not given</Badge>) : "Doesn't expire",
                        CalendarClock,
                      ],
                      ["Uploaded", <span key="u" suppressHydrationWarning>{when(permit.uploadedAt)}</span>],
                    ]}
                  />
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <Button size="sm" variant="dangerOutline" onClick={() => setDeciding({ permit, approve: false })}>
                      <X aria-hidden />
                      Reject
                    </Button>
                    <Button
                      size="sm"
                      variant="accent"
                      disabled={!ridePermitCanApprove(permit)}
                      title={ridePermitCanApprove(permit) ? undefined : "The image didn't load. Reload the page, or reject the permit."}
                      onClick={() => setDeciding({ permit, approve: true })}
                    >
                      <Check aria-hidden />
                      Approve
                    </Button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </SheetSection>
      {deciding?.approve ? (
        <ApproveDialog permit={deciding.permit} riderName={rider.riderName} onClose={() => setDeciding(null)} />
      ) : null}
      {deciding && !deciding.approve ? (
        <RejectDialog permit={deciding.permit} riderName={rider.riderName} onClose={() => setDeciding(null)} />
      ) : null}
    </Modal>
  );
}

function ApproveDialog({ permit, riderName, onClose }: { permit: RidePermitRow; riderName: string; onClose: () => void }) {
  const id = useId();
  const [expiresOn, setExpiresOn] = useState(permit.expiresOn ?? "");
  const today = manilaToday(new Date());
  const problem = !permit.needsExpiry
    ? null
    : !expiresOn
      ? "Enter the date on the permit."
      : expiresOn < today
        ? "This permit has already expired. Reject it and ask for a current one."
        : null;

  return (
    <FormDialog
      icon={<Check />}
      title={`Approve ${permit.label}`}
      description={`${riderName} · ${rideTypeLabels[permit.type]}`}
      submitLabel="Approve"
      tone="accent"
      canSubmit={problem === null}
      problem={problem}
      action={() =>
        reviewRidePermitAction({
          permitId: permit.id,
          approve: true,
          expiresOn: permit.needsExpiry ? expiresOn : null,
          note: "",
          expectedUploadedAt: permit.uploadedAt,
        })
      }
      success="Permit approved."
      onClose={onClose}
    >
      {permit.needsExpiry ? (
        <div>
          <label htmlFor={`${id}-expires`} className={labelClass}>
            Valid until
          </label>
          <input
            id={`${id}-expires`}
            type="date"
            min={today}
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink-muted">
            Check it against the photo and correct it if the rider typed it wrong. Valid through this day in Manila.
          </p>
        </div>
      ) : (
        <p className="text-sm text-ink-muted">This permit has no expiry date.</p>
      )}
    </FormDialog>
  );
}

function RejectDialog({ permit, riderName, onClose }: { permit: RidePermitRow; riderName: string; onClose: () => void }) {
  const [note, setNote] = useState("");
  const length = note.trim().length;
  const problem =
    length < RIDE_PERMIT_REJECT_NOTE_MIN
      ? "Give the rider a reason."
      : length > RIDE_PERMIT_NOTE_MAX
        ? `Keep the reason under ${RIDE_PERMIT_NOTE_MAX} characters.`
        : null;

  return (
    <FormDialog
      icon={<X />}
      title={`Reject ${permit.label}`}
      description={`${riderName} · ${rideTypeLabels[permit.type]}`}
      submitLabel="Reject"
      tone="danger"
      canSubmit={problem === null}
      problem={problem}
      action={() =>
        reviewRidePermitAction({ permitId: permit.id, approve: false, expiresOn: null, note, expectedUploadedAt: permit.uploadedAt })
      }
      success="Permit rejected. The rider can upload a new one."
      onClose={onClose}
    >
      <ReasonField
        value={note}
        onChange={setNote}
        label="Reason for the rider"
        placeholder="e.g. The photo is blurry. Retake it in good light."
        minChars={RIDE_PERMIT_REJECT_NOTE_MIN}
        hint="The rider sees this"
        prompts={["The photo is blurry.", "This is not the right permit.", "The permit has expired."]}
      />
    </FormDialog>
  );
}
