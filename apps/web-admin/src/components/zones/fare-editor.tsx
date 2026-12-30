"use client";

import {
  DistanceBasis,
  PricingModel,
  computeDeliveryFeeCentavos,
  describeFare,
  describeServiceFee,
  distanceBasisLabels,
  pricingModelLabels,
  validateFareConfig,
  type FareConfig,
  type FareConfigErrors,
} from "@norte/shared";
import { ArrowLeft, Check, Plus, ReceiptText, SlidersHorizontal, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";

import { saveZoneFareAction } from "@/app/(admin)/zones/actions";
import { peso } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { toast } from "@/components/ui/toast";
import { FareReviewStep } from "@/components/zones/fare-review-step";
import {
  FARE_REASON_MAX,
  FARE_REASON_MIN,
  FARE_REVIEW_KM,
  fareChangeReview,
  fareReasonLength,
} from "@/lib/admin/fare-review";
import {
  nextDistanceBandDefault,
  nextServiceFeeBandDefault,
  summarizeFareLimits,
} from "@/lib/admin/zone-quote";
import { cn } from "@/lib/utils";

/** Text the admin types, kept as text so a half-typed number is not lost. */
type Draft = {
  pricingModel: FareConfig["pricingModel"];
  distanceBasis: FareConfig["distanceBasis"];
  base: string;
  includedKm: string;
  perKm: string;
  bands: { upToKm: string; fee: string }[];
  min: string;
  max: string;
  rounding: string;
  maxKm: string;
  noStore: string;
  roadFactor: string;
  /** Shop service fee by item budget (ADR-029). */
  serviceBands: { over: string; fee: string }[];
};

const pesoText = (centavos: number) => String(centavos / 100);
const kmText = (meters: number) => String(meters / 1000);

function toDraft(c: FareConfig): Draft {
  return {
    pricingModel: c.pricingModel,
    distanceBasis: c.distanceBasis,
    base: pesoText(c.baseFeeCentavos),
    includedKm: kmText(c.includedMeters),
    perKm: pesoText(c.perKmCentavos),
    bands: c.bands.map((b) => ({ upToKm: kmText(b.upToMeters), fee: pesoText(b.feeCentavos) })),
    min: pesoText(c.minFeeCentavos),
    max: c.maxFeeCentavos == null ? "" : pesoText(c.maxFeeCentavos),
    rounding: pesoText(c.roundingStepCentavos),
    maxKm: kmText(c.maxDistanceMeters),
    noStore: pesoText(c.noStoreFeeCentavos),
    roadFactor: String(c.roadFactorPermille / 1000),
    serviceBands: c.serviceFeeBands.map((b) => ({ over: pesoText(b.overCentavos), fee: pesoText(b.feeCentavos) })),
  };
}

/** NaN for blank or non-numeric text, so validation names the field. */
const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const centavos = (text: string) => Math.round(num(text) * 100);
const meters = (text: string) => Math.round(num(text) * 1000);

function toConfig(d: Draft): FareConfig {
  return {
    pricingModel: d.pricingModel,
    distanceBasis: d.distanceBasis,
    baseFeeCentavos: d.pricingModel === PricingModel.Bands ? 0 : centavos(d.base),
    includedMeters: d.pricingModel === PricingModel.PerKm ? meters(d.includedKm) : 0,
    perKmCentavos: d.pricingModel === PricingModel.PerKm ? centavos(d.perKm) : 0,
    bands:
      d.pricingModel === PricingModel.Bands
        ? d.bands.map((b) => ({ upToMeters: meters(b.upToKm), feeCentavos: centavos(b.fee) }))
        : [],
    minFeeCentavos: d.min.trim() === "" ? 0 : centavos(d.min),
    maxFeeCentavos: d.max.trim() === "" ? null : centavos(d.max),
    roundingStepCentavos: centavos(d.rounding),
    maxDistanceMeters: meters(d.maxKm),
    noStoreFeeCentavos: centavos(d.noStore),
    roadFactorPermille: Math.round(num(d.roadFactor) * 1000),
    serviceFeeBands: d.serviceBands.map((b) => ({ overCentavos: centavos(b.over), feeCentavos: centavos(b.fee) })),
  };
}

function Field({
  label,
  unit,
  value,
  onChange,
  error,
  hint,
  placeholder,
}: {
  label: string;
  unit?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
        {unit ? <span className="font-normal text-ink-muted"> ({unit})</span> : null}
      </label>
      <input
        id={id}
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        className={inputClass}
      />
      {error || hint ? (
        <p id={`${id}-msg`} className={cn("mt-1 text-xs leading-snug", error ? "text-danger" : "text-ink-muted")}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-semibold text-ink">{label}</legend>
      <div className="flex flex-wrap gap-1.5" role="radiogroup">
        {(Object.keys(options) as T[]).map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={value === key}
            onClick={() => onChange(key)}
            className={cn(
              "h-9 rounded-xl px-3 text-xs font-semibold transition duration-fast",
              value === key ? "bg-primary text-primary-fg" : "bg-surface-card text-ink-muted shadow-rim hover:text-ink",
            )}
          >
            {options[key]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function shortDelta(oldFee: number | null, newFee: number | null): { text: string; tone: "up" | "down" | "muted" } | null {
  if (oldFee === newFee) return null;
  if (oldFee == null && newFee != null) return { text: "New", tone: "up" };
  if (oldFee != null && newFee == null) return { text: "Off", tone: "down" };
  if (oldFee == null || newFee == null) return null;
  const diff = newFee - oldFee;
  const amount = Math.abs(diff) / 100;
  const formatted = `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
  return diff > 0 ? { text: `+${formatted}`, tone: "up" } : { text: `−${formatted}`, tone: "down" };
}

/** Fee at each review distance, with optional live delta badges against `compareTo`. */
export function FeeGrid({
  config,
  label,
  compareTo,
}: {
  config: FareConfig;
  label: string;
  compareTo?: FareConfig;
}) {
  return (
    <dl className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-8" aria-label={label}>
      {FARE_REVIEW_KM.map((k) => {
        const fee = computeDeliveryFeeCentavos(config, k * 1000);
        const oldFee = compareTo ? computeDeliveryFeeCentavos(compareTo, k * 1000) : fee;
        const delta = compareTo ? shortDelta(oldFee, fee) : null;
        return (
          <div
            key={k}
            className={cn(
              "rounded-xl px-2 py-2 text-center shadow-rim",
              delta ? "bg-warning-soft" : "bg-surface-card",
            )}
          >
            <dt className="text-[11px] text-ink-muted">{k} km</dt>
            <dd className="text-sm font-semibold tabular-nums text-ink">{fee == null ? "—" : peso(fee)}</dd>
            {delta ? (
              <dd
                className={cn(
                  "mt-0.5 text-[10px] font-semibold tabular-nums",
                  delta.tone === "up" ? "text-info-ink" : delta.tone === "down" ? "text-danger" : "text-ink-muted",
                )}
              >
                {delta.text}
              </dd>
            ) : null}
          </div>
        );
      })}
    </dl>
  );
}

function Stepper({ step }: { step: "edit" | "review" }) {
  const isReview = step === "review";
  const steps = [
    { n: 1, label: "Edit rules", active: !isReview, done: isReview },
    { n: 2, label: "Review impact", active: isReview, done: false },
    { n: 3, label: "Confirm", active: isReview, done: false },
  ];
  return (
    <ol aria-label="Steps" className="mb-5 flex flex-wrap items-center gap-2 text-xs">
      {steps.map((item, idx) => (
        <li key={item.n} className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold",
              item.done
                ? "bg-success-soft text-success"
                : item.active
                  ? "bg-info-soft text-info-ink"
                  : "bg-surface-muted text-ink-muted",
            )}
          >
            {item.done ? (
              <Check aria-hidden className="h-3 w-3" />
            ) : (
              <span className="tabular-nums">{item.n}.</span>
            )}
            {item.label}
          </span>
          {idx < steps.length - 1 ? <span aria-hidden className="text-ink-subtle">→</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** The version a change starts from: its id goes to the server, which refuses the save if it is no longer current. */
type Base = { versionId: string; config: FareConfig };

export type FarePreset = { config: FareConfig; sourceLabel: string };

/**
 * Controlled dialog for changing a zone's fare (F7.5, ADR-026). Mount only while open so drafts start fresh.
 * Every save appends a version; errands already priced keep their fee.
 */
export function FareEditorDialog({
  zoneId,
  zoneName,
  versionId,
  initial,
  preset,
  onClose,
}: {
  zoneId: string;
  zoneName: string;
  /** The current version's id (`zone_fare_config.id`). */
  versionId: string;
  initial: FareConfig;
  /** Optional historical version loaded via "Restore in editor". */
  preset?: FarePreset;
  onClose: () => void;
}) {
  const [step, setStep] = useState<"edit" | "review">("edit");
  const rootRef = useRef<HTMLDivElement>(null);
  const [base, setBase] = useState<Base>({ versionId, config: initial });
  const [draft, setDraft] = useState<Draft>(() => toDraft(preset?.config ?? initial));
  const [note, setNote] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const noteId = useId();

  const config = useMemo(() => toConfig(draft), [draft]);
  const errors: FareConfigErrors = useMemo(() => validateFareConfig(config), [config]);
  const valid = Object.keys(errors).length === 0;
  const review = useMemo(() => (valid ? fareChangeReview(base.config, config) : null), [valid, base, config]);
  const changed = review?.changed ?? false;
  const changedCount = review ? review.rules.filter((r) => r.changed).length : 0;
  const reasonLength = fareReasonLength(note);
  const reasonOk = reasonLength >= FARE_REASON_MIN && reasonLength <= FARE_REASON_MAX;
  const confirmMatches = confirmText.trim() === zoneName;

  // Move focus to the active step heading on edit <-> review switches.
  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>("[data-step-heading]")?.focus();
  }, [step]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  function startAgain() {
    setBase({ versionId, config: initial });
    setDraft(toDraft(initial));
    setNote("");
    setConfirmText("");
    setServerError(null);
    setStep("edit");
  }

  function save() {
    if (pending || !review || !confirmMatches) return;
    setServerError(null);
    startTransition(async () => {
      const result = await saveZoneFareAction(zoneId, config, note, base.versionId, confirmText.trim());
      if (result.error) {
        setServerError(result.error);
        return;
      }
      toast(`Saved. New quotes for ${zoneName} use this fare; errands already priced keep their fee.`);
      onClose();
    });
  }

  const editHint = !valid
    ? "Fix the highlighted fields to continue."
    : !changed
      ? "No changes from the current fare yet."
      : reasonLength < FARE_REASON_MIN
        ? `Add ${FARE_REASON_MIN - reasonLength} more character${FARE_REASON_MIN - reasonLength === 1 ? "" : "s"} to the reason.`
        : reasonLength > FARE_REASON_MAX
          ? `Reason must be under ${FARE_REASON_MAX} characters.`
          : `${changedCount} rule${changedCount === 1 ? "" : "s"} changed · ready to review.`;

  const footer =
    step === "edit" ? (
      <>
        <p className="mr-auto text-xs text-ink-muted">{editHint}</p>
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="accent" disabled={!valid || !changed || !reasonOk} onClick={() => setStep("review")}>
          Review changes
        </Button>
      </>
    ) : (
      <>
        <Button
          variant="outline"
          className="mr-auto"
          disabled={pending}
          onClick={() => {
            setServerError(null);
            setStep("edit");
          }}
        >
          <ArrowLeft aria-hidden />
          Back to edit
        </Button>
        <Button variant="quiet" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="accent"
          disabled={!confirmMatches || pending}
          loading={pending}
          loadingLabel="Saving…"
          onClick={save}
        >
          Save new fare
        </Button>
      </>
    );

  return (
    <Modal
      size="xl"
      icon={<ReceiptText />}
      title={`Change the fare for ${zoneName}`}
      description="New quotes use it as soon as you save. Errands already priced keep their fee."
      busy={pending}
      onClose={onClose}
      footer={footer}
    >
      <div ref={rootRef}>
        <Stepper step={step} />

        {step === "review" && review ? (
          <FareReviewStep
            zoneName={zoneName}
            rules={review.rules}
            rows={review.rows}
            warnings={review.warnings}
            reason={note}
            confirmText={confirmText}
            onConfirmTextChange={setConfirmText}
            saving={pending}
            error={serverError}
            onStartAgain={versionId !== base.versionId ? startAgain : undefined}
          />
        ) : (
          <div className="space-y-4">
            <h3 data-step-heading tabIndex={-1} className="sr-only outline-none">
              Step 1 of 3 · Edit the fare
            </h3>

            {preset ? (
              <Notice tone="info" title="Restoring a previous version">
                Loaded rules from <span className="font-semibold">{preset.sourceLabel}</span>. Review or adjust values,
                add a reason below, then continue.
              </Notice>
            ) : null}

            {/* 1. Delivery pricing */}
            <section className="space-y-4 rounded-2xl bg-surface p-4 shadow-rim">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-ink">Delivery pricing</h4>
              </div>

              <Segmented
                label="Pricing model"
                value={draft.pricingModel}
                options={pricingModelLabels}
                onChange={(v) => {
                  set("pricingModel", v);
                  if (v === PricingModel.Bands && draft.bands.length === 0) {
                    set("bands", [nextDistanceBandDefault([], draft.maxKm, draft.base)]);
                  }
                }}
              />

              {draft.pricingModel !== PricingModel.Bands ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field
                    label={draft.pricingModel === PricingModel.Flat ? "Fee per delivery" : "Base fee"}
                    unit="₱"
                    value={draft.base}
                    onChange={(v) => set("base", v)}
                    error={errors.baseFeeCentavos}
                  />
                  {draft.pricingModel === PricingModel.PerKm ? (
                    <>
                      <Field
                        label="Base fee covers"
                        unit="km"
                        value={draft.includedKm}
                        onChange={(v) => set("includedKm", v)}
                        error={errors.includedMeters}
                        hint="0 = charge every km"
                      />
                      <Field
                        label="Each extra km"
                        unit="₱"
                        value={draft.perKm}
                        onChange={(v) => set("perKm", v)}
                        error={errors.perKmCentavos}
                        hint="Charged per metre, pro rata"
                      />
                    </>
                  ) : null}
                </div>
              ) : (
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-ink">Distance bands</p>
                  <ul className="space-y-2">
                    {draft.bands.map((band, i) => (
                      <li key={i} className="flex items-end gap-2">
                        <div className="flex-1">
                          <Field
                            label={`Band ${i + 1}: up to`}
                            unit="km"
                            value={band.upToKm}
                            onChange={(v) =>
                              set("bands", draft.bands.map((b, j) => (j === i ? { ...b, upToKm: v } : b)))
                            }
                          />
                        </div>
                        <div className="flex-1">
                          <Field
                            label="Fee"
                            unit="₱"
                            value={band.fee}
                            onChange={(v) =>
                              set("bands", draft.bands.map((b, j) => (j === i ? { ...b, fee: v } : b)))
                            }
                          />
                        </div>
                        <Button
                          size="sm"
                          variant="quiet"
                          aria-label={`Remove band ${i + 1}`}
                          disabled={draft.bands.length === 1}
                          onClick={() => set("bands", draft.bands.filter((_, j) => j !== i))}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </li>
                    ))}
                  </ul>
                  {errors.bands ? <p className="mt-1 text-xs text-danger">{errors.bands}</p> : null}
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    disabled={draft.bands.length >= 10}
                    onClick={() =>
                      set("bands", [...draft.bands, nextDistanceBandDefault(draft.bands, draft.maxKm, draft.base)])
                    }
                  >
                    <Plus aria-hidden />
                    Add band
                  </Button>
                </div>
              )}

              <Segmented
                label="Distance measured from"
                value={draft.distanceBasis}
                options={distanceBasisLabels}
                onChange={(v) => set("distanceBasis", v)}
              />
              {draft.distanceBasis === DistanceBasis.RiderStoreDropoff ? (
                <p className="-mt-2 text-xs text-ink-muted">
                  Each rider in the customer&apos;s list then shows their own fee; picking the rider locks it.
                </p>
              ) : null}
            </section>

            {/* 2. Shop service fee */}
            <section className="space-y-3 rounded-2xl bg-surface p-4 shadow-rim">
              <div>
                <h4 className="text-sm font-semibold text-ink">Shop service fee</h4>
                <p className="mt-0.5 text-xs text-ink-muted">
                  By the customer&apos;s item budget. All of it goes to the rider; no commission is taken from it. No
                  bands = no service fee.
                </p>
              </div>
              {draft.serviceBands.length > 0 ? (
                <ul className="space-y-2">
                  {draft.serviceBands.map((band, i) => (
                    <li key={i} className="flex items-end gap-2">
                      <div className="flex-1">
                        <Field
                          label="Budget over"
                          unit="₱"
                          value={band.over}
                          onChange={(v) =>
                            set("serviceBands", draft.serviceBands.map((b, j) => (j === i ? { ...b, over: v } : b)))
                          }
                        />
                      </div>
                      <div className="flex-1">
                        <Field
                          label="Service fee"
                          unit="₱"
                          value={band.fee}
                          onChange={(v) =>
                            set("serviceBands", draft.serviceBands.map((b, j) => (j === i ? { ...b, fee: v } : b)))
                          }
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="quiet"
                        aria-label={`Remove service fee band ${i + 1}`}
                        onClick={() => set("serviceBands", draft.serviceBands.filter((_, j) => j !== i))}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {errors.serviceFeeBands ? <p className="text-xs text-danger">{errors.serviceFeeBands}</p> : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={draft.serviceBands.length >= 10}
                  onClick={() =>
                    set("serviceBands", [...draft.serviceBands, nextServiceFeeBandDefault(draft.serviceBands)])
                  }
                >
                  <Plus aria-hidden />
                  Add service fee band
                </Button>
                {valid ? (
                  <p className="text-xs text-ink-muted">{describeServiceFee(config.serviceFeeBands)}.</p>
                ) : null}
              </div>
            </section>

            {/* 3. Limits and rounding */}
            <details className="rounded-2xl bg-surface p-4 shadow-rim">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-semibold text-ink">
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal aria-hidden className="h-4 w-4 text-info" />
                  Limits &amp; rounding
                </span>
                {valid ? (
                  <span className="text-xs font-normal tabular-nums text-ink-muted">
                    {summarizeFareLimits(config)}
                  </span>
                ) : null}
              </summary>
              <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-3">
                <Field label="Minimum fee" unit="₱" value={draft.min} onChange={(v) => set("min", v)} error={errors.minFeeCentavos} placeholder="0" />
                <Field label="Maximum fee" unit="₱" value={draft.max} onChange={(v) => set("max", v)} error={errors.maxFeeCentavos} placeholder="No cap" hint="Empty = no cap" />
                <Field label="Round up to" unit="₱" value={draft.rounding} onChange={(v) => set("rounding", v)} error={errors.roundingStepCentavos} placeholder="e.g. 5" hint="e.g. 5 = nearest ₱5" />
                <Field label="Longest delivery" unit="km" value={draft.maxKm} onChange={(v) => set("maxKm", v)} error={errors.maxDistanceMeters} placeholder="e.g. 15" hint="No quote beyond this" />
                <Field label="Shop, any nearby store" unit="₱" value={draft.noStore} onChange={(v) => set("noStore", v)} error={errors.noStoreFeeCentavos} placeholder="e.g. 55" hint="When there is no store pin" />
                <Field label="Road factor" value={draft.roadFactor} onChange={(v) => set("roadFactor", v)} error={errors.roadFactorPermille} placeholder="e.g. 1.3" hint="Straight line × this if Google can't answer" />
              </div>
            </details>

            {/* 4. Live preview */}
            <section className="rounded-2xl bg-surface p-4 shadow-rim">
              <p className="text-sm font-semibold text-ink">Live preview</p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {valid ? describeFare(config) : "Fix the highlighted fields to see fees."}
              </p>
              {valid ? <FeeGrid config={config} compareTo={base.config} label="Fee by distance after the change" /> : null}
            </section>

            {/* 5. Audit reason */}
            <section className="rounded-2xl bg-surface p-4 shadow-rim">
              <label htmlFor={noteId} className={labelClass}>
                Why the change
              </label>
              <textarea
                id={noteId}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                maxLength={FARE_REASON_MAX + 50}
                placeholder="e.g. Pilot review: riders asked for ₱3 per km from January."
                aria-describedby={`${noteId}-count`}
                aria-invalid={reasonLength > FARE_REASON_MAX ? true : undefined}
                className={textareaClass}
              />
              <p
                id={`${noteId}-count`}
                aria-live="polite"
                className={cn(
                  "mt-1 text-xs leading-snug",
                  reasonLength > FARE_REASON_MAX ? "text-danger" : "text-ink-muted",
                )}
              >
                {reasonLength < FARE_REASON_MIN
                  ? `Required. ${FARE_REASON_MIN - reasonLength} more character${FARE_REASON_MIN - reasonLength === 1 ? "" : "s"} needed.`
                  : reasonLength > FARE_REASON_MAX
                    ? `Keep the reason under ${FARE_REASON_MAX} characters (${reasonLength} now).`
                    : `${reasonLength} / ${FARE_REASON_MAX} characters. Kept with this version.`}
              </p>
            </section>
          </div>
        )}
      </div>
    </Modal>
  );
}
