"use client";

import type { KycDocumentLink, RiderVehicleDetailsRow } from "@/lib/admin/kyc-documents";
import type { KycQueueRow } from "@/lib/admin/kyc";
import {
  KYC_REJECTION_NOTE_MIN_CHARS,
  KycDocumentKind,
  KycDocumentReviewStatus,
  kycDocumentTone,
  toneFor,
} from "@norte/shared";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  Loader2,
  Maximize,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { statusIcon } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";
import { cn } from "@/lib/utils";

import { KycImage } from "./kyc-image";

/** A document as the queue shows it: `saving` while its review is in flight. */
export type ReviewDoc = KycDocumentLink & { saving?: boolean };

type View = { zoom: number; rot: number; x: number; y: number };
const RESET: View = { zoom: 1, rot: 0, x: 0, y: 0 };
const ZOOM_MIN = 1;
const ZOOM_MAX = 6;
const ZOOM_STEP = 1.25;

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** Which photo to hold next to each one when comparing. */
const COMPARE_WITH: Record<KycDocumentKind, KycDocumentKind[]> = {
  [KycDocumentKind.Selfie]: [KycDocumentKind.DriversLicenseFront, KycDocumentKind.GovernmentId],
  [KycDocumentKind.GovernmentId]: [KycDocumentKind.Selfie, KycDocumentKind.DriversLicenseFront],
  [KycDocumentKind.DriversLicenseFront]: [KycDocumentKind.Selfie, KycDocumentKind.GovernmentId],
  [KycDocumentKind.DriversLicenseBack]: [KycDocumentKind.DriversLicenseFront],
  [KycDocumentKind.VehicleOr]: [KycDocumentKind.VehicleCr, KycDocumentKind.VehiclePhoto],
  [KycDocumentKind.VehicleCr]: [KycDocumentKind.VehicleOr, KycDocumentKind.VehiclePhoto],
  [KycDocumentKind.VehiclePhoto]: [KycDocumentKind.VehicleOr, KycDocumentKind.VehicleCr],
};

/** What the reviewer should read off this photo and match. */
function factsFor(
  kind: KycDocumentKind,
  rider: KycQueueRow,
  vehicle?: RiderVehicleDetailsRow,
): { label: string; value: string | null }[] {
  const id = rider.identity;
  const name = { label: "Legal name", value: id?.legalName ?? null };
  const born = { label: "Birthdate", value: id?.birthdate ?? null };
  const plate = { label: "Plate", value: vehicle?.plateNumber ?? null };
  switch (kind) {
    case KycDocumentKind.GovernmentId:
      return [name, born, { label: id?.idTypeLabel ?? "ID number", value: id?.idNumber ?? null }];
    case KycDocumentKind.DriversLicenseFront:
      return [
        name,
        born,
        { label: "License no.", value: vehicle?.licenseNumber ?? null },
        { label: "Expires", value: vehicle?.licenseExpiry ?? null },
      ];
    case KycDocumentKind.DriversLicenseBack:
      return [
        { label: "License no.", value: vehicle?.licenseNumber ?? null },
        { label: "Restrictions", value: "Must cover the declared unit" },
      ];
    case KycDocumentKind.VehicleOr:
      return [plate, { label: "OR no.", value: vehicle?.orNumber ?? null }, ...engineChassis(vehicle)];
    case KycDocumentKind.VehicleCr:
      return [plate, { label: "CR no.", value: vehicle?.crNumber ?? null }, name, ...engineChassis(vehicle)];
    case KycDocumentKind.Selfie:
      return [
        name,
        { label: "Match", value: "Same face as the license / ID photo" },
      ];
    case KycDocumentKind.VehiclePhoto:
      return [plate, { label: "Match", value: "Unit matches the declared tier and OR/CR" }];
  }
}

function engineChassis(vehicle?: RiderVehicleDetailsRow) {
  const out: { label: string; value: string | null }[] = [];
  if (vehicle?.engineNumber) out.push({ label: "Engine", value: vehicle.engineNumber });
  if (vehicle?.chassisNumber) out.push({ label: "Chassis", value: vehicle.chassisNumber });
  return out;
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.tagName === "SELECT" || target.isContentEditable)
  );
}

/**
 * Full-screen review of one rider's photos: zoom, pan, rotate, compare two
 * side by side, and approve / reject without leaving the viewer. Approving
 * moves on to the next photo still pending, so a clean application is a run
 * of A presses.
 */
export function KycDocumentViewer({
  rider,
  vehicle,
  documents,
  startKind,
  readOnly,
  error,
  onReview,
  onClose,
}: {
  rider: KycQueueRow;
  vehicle?: RiderVehicleDetailsRow;
  documents: ReviewDoc[];
  startKind: KycDocumentKind;
  readOnly: boolean;
  error: string | null;
  onReview: (doc: ReviewDoc, approve: boolean, note?: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<KycDocumentKind>(startKind);
  const [view, setView] = useState<View>(RESET);
  const [compareKind, setCompareKind] = useState<KycDocumentKind | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");

  const index = Math.max(
    0,
    documents.findIndex((d) => d.kind === kind),
  );
  const doc = documents[index];
  const compareDoc = compareKind ? documents.find((d) => d.kind === compareKind) : undefined;
  const partners = (doc ? COMPARE_WITH[doc.kind] : []).filter((k) => documents.some((d) => d.kind === k));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const goTo = useCallback((next: KycDocumentKind) => {
    setKind(next);
    setView(RESET);
    setRejecting(false);
    setNote("");
  }, []);

  // Keep the comparison meaningful when the main photo changes.
  useEffect(() => {
    setCompareKind((current) => {
      if (current === null) return null;
      if (current !== kind && partners.includes(current)) return current;
      return partners[0] ?? null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- partners derives from kind
  }, [kind]);

  const step = (delta: number) => {
    if (documents.length === 0) return;
    const next = documents[(index + delta + documents.length) % documents.length];
    if (next) goTo(next.kind);
  };

  /** Next photo after this one that still needs a decision. */
  const advanceFrom = (from: KycDocumentKind) => {
    const start = documents.findIndex((d) => d.kind === from);
    for (let i = 1; i <= documents.length; i++) {
      const next = documents[(start + i) % documents.length];
      if (next && next.kind !== from && next.reviewStatus === KycDocumentReviewStatus.Pending) {
        goTo(next.kind);
        return;
      }
    }
  };

  const approve = () => {
    if (!doc || readOnly || doc.reviewStatus === KycDocumentReviewStatus.Approved) return;
    onReview(doc, true);
    advanceFrom(doc.kind);
  };

  const saveReject = () => {
    if (!doc || note.trim().length < KYC_REJECTION_NOTE_MIN_CHARS) return;
    onReview(doc, false, note.trim());
    setRejecting(false);
    setNote("");
    advanceFrom(doc.kind);
  };

  const zoomBy = (factor: number) =>
    setView((v) => {
      const zoom = clampZoom(v.zoom * factor);
      return zoom === 1 ? { ...v, zoom, x: 0, y: 0 } : { ...v, zoom };
    });

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const handled = (() => {
      switch (key) {
        case "arrowright":
        case "j":
          step(1);
          return true;
        case "arrowleft":
        case "k":
          step(-1);
          return true;
        case "a":
          approve();
          return true;
        case "x":
          if (!readOnly && doc?.reviewStatus !== KycDocumentReviewStatus.Rejected) setRejecting(true);
          return true;
        case "r":
          setView((v) => ({ ...v, rot: (v.rot + 90) % 360 }));
          return true;
        case "+":
        case "=":
          zoomBy(ZOOM_STEP);
          return true;
        case "-":
          zoomBy(1 / ZOOM_STEP);
          return true;
        case "0":
          setView(RESET);
          return true;
        case "c":
          setCompareKind((c) => (c ? null : (partners[0] ?? null)));
          return true;
        default:
          return false;
      }
    })();
    if (handled) event.preventDefault();
  };

  const required = documents.length;
  const approved = documents.filter((d) => d.reviewStatus === KycDocumentReviewStatus.Approved).length;

  return (
    <dialog
      ref={dialogRef}
      aria-label={`Review photos for ${rider.displayName}`}
      onKeyDown={onKeyDown}
      onClose={onClose}
      onCancel={(event) => {
        // Esc first backs out of a half-written rejection.
        if (rejecting) {
          event.preventDefault();
          setRejecting(false);
          setNote("");
        }
      }}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-ink backdrop:bg-graphite/80"
    >
      <div className="flex h-full animate-scale-in flex-col gap-3 p-3 lg:flex-row lg:p-4">
        {/* Photo stage */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-3xl bg-graphite">
          <header className="flex flex-wrap items-center gap-2 px-4 pb-2 pt-3 text-graphite-fg">
            <p className="min-w-0 flex-1 truncate text-sm">
              <span className="font-semibold">{rider.displayName}</span>
              <span className="text-graphite-muted">
                {" "}
                · {doc?.label} · {index + 1} of {documents.length}
              </span>
            </p>
            {partners.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <StageButton
                  label={compareKind ? "Stop comparing (C)" : "Compare side by side (C)"}
                  pressed={compareKind !== null}
                  onClick={() => setCompareKind((c) => (c ? null : (partners[0] ?? null)))}
                >
                  <Columns2 aria-hidden className="h-4 w-4" />
                </StageButton>
                {compareKind ? (
                  <select
                    aria-label="Compare with"
                    value={compareKind}
                    onChange={(e) => setCompareKind(e.target.value as KycDocumentKind)}
                    className="h-9 rounded-xl bg-graphite-raised px-2 text-xs text-graphite-fg"
                  >
                    {partners.map((k) => (
                      <option key={k} value={k}>
                        vs {documents.find((d) => d.kind === k)?.label}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            ) : null}
          </header>

          <div className={cn("grid min-h-0 flex-1 gap-2 px-2", compareDoc ? "grid-cols-2" : "grid-cols-1")}>
            {doc ? <Stage key={doc.kind} doc={doc} view={view} onView={setView} /> : null}
            {compareDoc ? (
              <div className="relative min-h-0">
                <span className="absolute left-3 top-3 z-10 rounded-full bg-graphite/80 px-2.5 py-1 text-[11px] font-semibold text-graphite-fg">
                  {compareDoc.label}
                </span>
                <Stage key={`cmp-${compareDoc.kind}`} doc={compareDoc} />
              </div>
            ) : null}
          </div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 px-4 py-2">
            <StageButton label="Previous photo (←)" onClick={() => step(-1)}>
              <ChevronLeft aria-hidden className="h-4 w-4" />
            </StageButton>
            <StageButton label="Zoom out (−)" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={view.zoom <= ZOOM_MIN}>
              <ZoomOut aria-hidden className="h-4 w-4" />
            </StageButton>
            <span className="w-12 text-center text-xs tabular-nums text-graphite-muted" aria-live="polite">
              {Math.round(view.zoom * 100)}%
            </span>
            <StageButton label="Zoom in (+)" onClick={() => zoomBy(ZOOM_STEP)} disabled={view.zoom >= ZOOM_MAX}>
              <ZoomIn aria-hidden className="h-4 w-4" />
            </StageButton>
            <StageButton label="Rotate (R)" onClick={() => setView((v) => ({ ...v, rot: (v.rot + 90) % 360 }))}>
              <RotateCw aria-hidden className="h-4 w-4" />
            </StageButton>
            <StageButton label="Fit (0)" onClick={() => setView(RESET)}>
              <Maximize aria-hidden className="h-4 w-4" />
            </StageButton>
            {doc ? (
              <a
                href={doc.viewUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open original in a new tab"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-graphite-fg transition-colors duration-fast hover:bg-graphite-raised"
              >
                <ExternalLink aria-hidden className="h-4 w-4" />
                <span className="sr-only">Open original in a new tab</span>
              </a>
            ) : null}
            <StageButton label="Next photo (→)" onClick={() => step(1)}>
              <ChevronRight aria-hidden className="h-4 w-4" />
            </StageButton>
          </div>

          {/* Filmstrip */}
          <ol className="flex gap-2 overflow-x-auto px-4 pb-4 pt-1" aria-label="Photos">
            {documents.map((d) => {
              const active = d.kind === doc?.kind;
              return (
                <li key={d.kind} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => goTo(d.kind)}
                    aria-current={active ? "true" : undefined}
                    title={`${d.label} — ${d.reviewStatus}`}
                    className={cn(
                      "group relative block h-16 w-14 overflow-hidden rounded-xl ring-2 ring-offset-2 ring-offset-graphite transition-[transform,box-shadow] duration-fast hover:-translate-y-0.5",
                      active ? "ring-info" : "ring-transparent",
                    )}
                  >
                    <Thumb doc={d} />
                    <StatusDot doc={d} className="absolute right-1 top-1" />
                    <span className="sr-only">
                      {d.label}, {d.reviewStatus}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Decision panel */}
        <aside className="flex max-h-[45vh] w-full shrink-0 flex-col overflow-y-auto rounded-3xl bg-surface-card p-5 shadow-rim lg:max-h-none lg:w-[340px]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-micro uppercase text-ink-muted">
                {approved} of {required} approved
              </p>
              <h2 className="mt-1 text-base font-semibold text-ink">{doc?.label}</h2>
            </div>
            <Button size="sm" variant="quiet" aria-label="Close (Esc)" title="Close (Esc)" onClick={() => dialogRef.current?.close()}>
              <X aria-hidden />
            </Button>
          </div>
          <Progress value={approved} total={required} className="mt-3" />

          {doc ? (
            <div className="mt-3 flex items-center gap-2">
              <Badge tone={toneFor(kycDocumentTone, doc.reviewStatus)} icon={statusIcon[doc.reviewStatus]} className="capitalize">
                {doc.reviewStatus}
              </Badge>
              {doc.saving ? (
                <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                  <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
                  Saving…
                </span>
              ) : null}
            </div>
          ) : null}

          {doc ? (
            <section className="mt-4 rounded-2xl bg-surface-lavender p-3 shadow-rim">
              <h3 className="text-xs font-semibold text-ink">Check against what the rider typed</h3>
              <dl className="mt-2 grid gap-1.5 text-xs">
                {factsFor(doc.kind, rider, vehicle).map((f) => (
                  <div key={f.label} className="flex justify-between gap-3">
                    <dt className="text-ink-muted">{f.label}</dt>
                    <dd className={cn("text-right font-semibold", f.value ? "text-ink" : "text-danger")}>
                      {f.value ?? "Not given"}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {doc?.reviewNote ? (
            <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">Reason: {doc.reviewNote}</p>
          ) : null}

          {error ? (
            <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
              {error}
            </p>
          ) : null}

          <div className="mt-auto pt-4">
            {readOnly ? (
              <p className="text-xs text-ink-muted">This rider is rejected. Undo the reject to review photos again.</p>
            ) : rejecting ? (
              <div>
                <ReasonField
                  value={note}
                  onChange={setNote}
                  label={`Reason for rejecting ${doc?.label ?? "this photo"}`}
                  placeholder="What should the rider fix? e.g. Glare covers the license number."
                  prompts={["The photo is blurry. Please retake it.", "Glare covers the details. Please retake it.", "This isn't the right document."]}
                  minChars={KYC_REJECTION_NOTE_MIN_CHARS}
                  hint="The rider sees this."
                />
                <div className="mt-2 flex gap-2">
                  <Button
                    size="md"
                    variant="danger"
                    className="flex-1"
                    disabled={note.trim().length < KYC_REJECTION_NOTE_MIN_CHARS}
                    onClick={saveReject}
                  >
                    Save rejection
                  </Button>
                  <Button
                    size="md"
                    variant="quiet"
                    onClick={() => {
                      setRejecting(false);
                      setNote("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button
                  size="md"
                  variant="outline"
                  className="flex-1 text-success"
                  disabled={!doc || doc.reviewStatus === KycDocumentReviewStatus.Approved}
                  onClick={approve}
                >
                  <Check aria-hidden />
                  {doc?.reviewStatus === KycDocumentReviewStatus.Approved ? "Approved" : "Approve"}
                  <Kbd>A</Kbd>
                </Button>
                <Button
                  size="md"
                  variant="dangerOutline"
                  className="flex-1"
                  disabled={!doc || doc.reviewStatus === KycDocumentReviewStatus.Rejected}
                  onClick={() => setRejecting(true)}
                >
                  <X aria-hidden />
                  Reject
                  <Kbd>X</Kbd>
                </Button>
              </div>
            )}

            <details className="mt-4 text-xs text-ink-muted">
              <summary className="cursor-pointer select-none py-1 hover:text-ink">Keyboard shortcuts</summary>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt><Kbd>←</Kbd> <Kbd>→</Kbd></dt><dd>Previous / next photo</dd>
                <dt><Kbd>A</Kbd></dt><dd>Approve and go to the next pending</dd>
                <dt><Kbd>X</Kbd></dt><dd>Reject with a reason</dd>
                <dt><Kbd>+</Kbd> <Kbd>−</Kbd> <Kbd>0</Kbd></dt><dd>Zoom in / out / fit</dd>
                <dt><Kbd>R</Kbd></dt><dd>Rotate 90°</dd>
                <dt><Kbd>C</Kbd></dt><dd>Compare side by side</dd>
                <dt><Kbd>Esc</Kbd></dt><dd>Close</dd>
              </dl>
              <p className="mt-2">Scroll to zoom, drag to pan, double-click to zoom in on a spot.</p>
            </details>
          </div>
        </aside>
      </div>
    </dialog>
  );
}

/**
 * One photo with zoom and pan. Controlled when `view` is given (the main
 * photo, driven by the toolbar and keys); a compare pane keeps its own.
 */
function Stage({ doc, view: controlled, onView }: { doc: ReviewDoc; view?: View; onView?: (v: View) => void }) {
  const [own, setOwn] = useState<View>(RESET);
  const view = controlled ?? own;
  const setView = useCallback(
    (update: (v: View) => View) => {
      if (onView && controlled) onView(update(controlled));
      else setOwn(update);
    },
    [controlled, onView],
  );
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      setView((v) => {
        const zoom = clampZoom(v.zoom * factor);
        return zoom === 1 ? { ...v, zoom, x: 0, y: 0 } : { ...v, zoom };
      });
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, [setView]);

  if (!doc.mimeType.startsWith("image/")) {
    return (
      <iframe
        title={doc.label}
        src={doc.viewUrl}
        className="h-full min-h-[40vh] w-full rounded-2xl bg-surface-card"
      />
    );
  }

  return (
    <div
      ref={boxRef}
      onPointerDown={(event) => {
        if (view.zoom <= 1) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY, ox: view.x, oy: view.y };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d) return;
        setView((v) => ({ ...v, x: d.ox + event.clientX - d.x, y: d.oy + event.clientY - d.y }));
      }}
      onPointerUp={() => {
        drag.current = null;
        setDragging(false);
      }}
      onDoubleClick={() => setView((v) => (v.zoom > 1 ? RESET : { ...v, zoom: 2.5 }))}
      className={cn(
        "relative flex h-full min-h-[40vh] touch-none items-center justify-center overflow-hidden rounded-2xl bg-black/30",
        view.zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
      )}
    >
      <KycImage
        src={doc.viewUrl}
        alt={doc.label}
        eager
        className="h-full w-full"
        imgClassName="select-none object-contain transition-transform duration-fast ease-out"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom}) rotate(${view.rot}deg)`,
          transitionDuration: dragging ? "0ms" : undefined,
        }}
      />
    </div>
  );
}

function StageButton({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-9 w-9 items-center justify-center rounded-xl text-graphite-fg transition-[background-color,transform] duration-fast active:scale-95 disabled:opacity-40",
        pressed ? "bg-info text-info-fg" : "hover:bg-graphite-raised",
      )}
    >
      {children}
    </button>
  );
}

/** Small image for strips and grids. */
export function Thumb({ doc, className }: { doc: ReviewDoc; className?: string }) {
  if (!doc.mimeType.startsWith("image/")) {
    return (
      <span className={cn("flex h-full w-full items-center justify-center bg-surface-muted text-[10px] font-semibold text-ink-muted", className)}>
        PDF
      </span>
    );
  }
  return <KycImage src={doc.viewUrl} alt="" className={cn("h-full w-full", className)} imgClassName="object-cover" />;
}

/** Review state as an icon dot, readable without colour. */
export function StatusDot({ doc, className }: { doc: ReviewDoc; className?: string }) {
  const base = "flex h-5 w-5 items-center justify-center rounded-full shadow-rim [&_svg]:h-3 [&_svg]:w-3";
  if (doc.saving) {
    return (
      <span className={cn(base, "bg-surface-card text-ink-muted", className)}>
        <Loader2 aria-hidden className="animate-spin" />
      </span>
    );
  }
  if (doc.reviewStatus === KycDocumentReviewStatus.Approved) {
    return (
      <span className={cn(base, "animate-scale-in bg-success text-white", className)}>
        <Check aria-hidden strokeWidth={3} />
      </span>
    );
  }
  if (doc.reviewStatus === KycDocumentReviewStatus.Rejected) {
    return (
      <span className={cn(base, "animate-scale-in bg-danger text-danger-fg", className)}>
        <X aria-hidden strokeWidth={3} />
      </span>
    );
  }
  return <span aria-hidden className={cn("h-2.5 w-2.5 rounded-full bg-surface-card ring-2 ring-ink-subtle", className)} />;
}

export function Progress({ value, total, className }: { value: number; total: number; className?: string }) {
  const pct = total === 0 ? 0 : Math.round((value / total) * 100);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={value}
      aria-label={`${value} of ${total} photos approved`}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-muted shadow-rim", className)}
    >
      <div
        className="h-full rounded-full bg-success transition-[width] duration-slow ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="ml-0.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-md bg-surface-muted px-1 font-sans text-[10px] font-semibold text-ink-muted shadow-rim">
      {children}
    </kbd>
  );
}
