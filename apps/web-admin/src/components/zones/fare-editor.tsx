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
import { Plus, Trash2 } from "lucide-react";
import { useId, useMemo, useState, useTransition } from "react";

import { saveZoneFareAction } from "@/app/(admin)/zones/actions";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/utils";

/** Distances the preview prices, in km. */
const PREVIEW_KM = [1, 2, 3, 5, 8, 10, 15, 20];

const inputClass =
  "h-10 w-full rounded-xl border border-transparent bg-surface-muted px-3 text-sm text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15 aria-[invalid=true]:border-danger";

const peso = (centavos: number) =>
  `₱${(centavos / 100).toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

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
  /** Pabili service fee by item budget (ADR-029). */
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
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-ink">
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
        <p id={`${id}-msg`} className={cn("mt-1 text-[11px] leading-snug", error ? "text-danger" : "text-ink-muted")}>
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
      <legend className="mb-1 text-xs font-semibold text-ink">{label}</legend>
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
              value === key ? "bg-primary text-primary-fg shadow-button-primary" : "bg-surface-muted text-ink-muted shadow-well hover:text-ink",
            )}
          >
            {options[key]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Edit one zone's fare rules (F7.5, ADR-026). Every save appends a version;
 * errands already priced keep their fee. Validation mirrors the server's
 * `admin_set_zone_fare`, and the preview uses the same pricing rule as quotes.
 */
export function FareEditor({ zoneId, zoneName, initial }: { zoneId: string; zoneName: string; initial: FareConfig }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const config = useMemo(() => toConfig(draft), [draft]);
  const errors: FareConfigErrors = useMemo(() => validateFareConfig(config), [config]);
  const valid = Object.keys(errors).length === 0;
  const changed = JSON.stringify(config) !== JSON.stringify(initial);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  function save() {
    setServerError(null);
    startTransition(async () => {
      const result = await saveZoneFareAction(zoneId, config, note);
      if (result.error) {
        setServerError(result.error);
        return;
      }
      setNote("");
      setSaved(true);
    });
  }

  return (
    <div className="space-y-4">
      <Segmented
        label="Pricing model"
        value={draft.pricingModel}
        options={pricingModelLabels}
        onChange={(v) => {
          set("pricingModel", v);
          if (v === PricingModel.Bands && draft.bands.length === 0) {
            set("bands", [{ upToKm: draft.maxKm, fee: draft.base }]);
          }
        }}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {draft.pricingModel !== PricingModel.Bands ? (
          <Field
            label={draft.pricingModel === PricingModel.Flat ? "Fee per delivery" : "Base fee"}
            unit="₱"
            value={draft.base}
            onChange={(v) => set("base", v)}
            error={errors.baseFeeCentavos}
          />
        ) : null}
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

      {draft.pricingModel === PricingModel.Bands ? (
        <div>
          <p className="mb-1 text-xs font-semibold text-ink">Bands</p>
          <ul className="space-y-2">
            {draft.bands.map((band, i) => (
              <li key={i} className="flex items-end gap-2">
                <div className="flex-1">
                  <Field
                    label={`Band ${i + 1}: up to`}
                    unit="km"
                    value={band.upToKm}
                    onChange={(v) => set("bands", draft.bands.map((b, j) => (j === i ? { ...b, upToKm: v } : b)))}
                  />
                </div>
                <div className="flex-1">
                  <Field
                    label="Fee"
                    unit="₱"
                    value={band.fee}
                    onChange={(v) => set("bands", draft.bands.map((b, j) => (j === i ? { ...b, fee: v } : b)))}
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
          {errors.bands ? <p className="mt-1 text-[11px] text-danger">{errors.bands}</p> : null}
          <Button
            size="sm"
            variant="outline"
            className="mt-2"
            disabled={draft.bands.length >= 10}
            onClick={() => set("bands", [...draft.bands, { upToKm: "", fee: "" }])}
          >
            <Plus aria-hidden />
            Add band
          </Button>
        </div>
      ) : null}

      <Segmented
        label="Distance measured from"
        value={draft.distanceBasis}
        options={distanceBasisLabels}
        onChange={(v) => set("distanceBasis", v)}
      />
      {draft.distanceBasis === DistanceBasis.RiderStoreDropoff ? (
        <p className="-mt-2 text-[11px] text-ink-muted">
          Each rider in the customer&apos;s list then shows their own fee; picking the rider locks it.
        </p>
      ) : null}

      <details className="rounded-2xl bg-surface-muted/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-ink">Limits and rounding</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Minimum fee" unit="₱" value={draft.min} onChange={(v) => set("min", v)} error={errors.minFeeCentavos} placeholder="0" />
          <Field label="Maximum fee" unit="₱" value={draft.max} onChange={(v) => set("max", v)} error={errors.maxFeeCentavos} hint="Empty = no cap" />
          <Field label="Round up to" unit="₱" value={draft.rounding} onChange={(v) => set("rounding", v)} error={errors.roundingStepCentavos} hint="e.g. 5 = nearest ₱5" />
          <Field label="Longest delivery" unit="km" value={draft.maxKm} onChange={(v) => set("maxKm", v)} error={errors.maxDistanceMeters} hint="No quote beyond this" />
          <Field label="Pabili, any nearby store" unit="₱" value={draft.noStore} onChange={(v) => set("noStore", v)} error={errors.noStoreFeeCentavos} hint="When there is no store pin" />
          <Field label="Road factor" value={draft.roadFactor} onChange={(v) => set("roadFactor", v)} error={errors.roadFactorPermille} hint="Straight line × this if Google can't answer" />
        </div>
      </details>

      <div>
        <p className="text-xs font-semibold text-ink">Pabili service fee</p>
        <p className="mb-1 text-[11px] text-ink-muted">
          By the customer&apos;s item budget. All of it goes to the rider; no commission is taken from it. No bands = no
          service fee.
        </p>
        <ul className="space-y-2">
          {draft.serviceBands.map((band, i) => (
            <li key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <Field
                  label={`Budget over`}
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
        {errors.serviceFeeBands ? <p className="mt-1 text-[11px] text-danger">{errors.serviceFeeBands}</p> : null}
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          disabled={draft.serviceBands.length >= 10}
          onClick={() => set("serviceBands", [...draft.serviceBands, { over: "", fee: "" }])}
        >
          <Plus aria-hidden />
          Add service fee band
        </Button>
        {valid ? <p className="mt-1 text-[11px] text-ink-muted">{describeServiceFee(config.serviceFeeBands)}.</p> : null}
      </div>

      <div className="rounded-2xl bg-surface-muted/60 p-3">
        <p className="text-xs font-semibold text-ink">Preview</p>
        <p className="mt-0.5 text-xs text-ink-muted">{valid ? describeFare(config) : "Fix the highlighted fields to see fees."}</p>
        {valid ? (
          <dl className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-8" aria-label="Fee by distance">
            {PREVIEW_KM.map((k) => {
              const fee = computeDeliveryFeeCentavos(config, k * 1000);
              return (
                <div key={k} className="rounded-xl bg-surface-card px-2 py-1.5 text-center shadow-well">
                  <dt className="text-[11px] text-ink-muted">{k} km</dt>
                  <dd className="text-sm font-semibold text-ink">{fee == null ? "—" : peso(fee)}</dd>
                </div>
              );
            })}
          </dl>
        ) : null}
      </div>

      <Field label="Why the change (optional)" value={note} onChange={setNote} hint="Kept with this version" />

      {serverError ? <Notice tone="danger" title="Not saved">{serverError}</Notice> : null}
      {saved ? <Notice tone="success">Saved. New quotes for {zoneName} use this fare; errands already priced keep their fee.</Notice> : null}

      <div className="flex justify-end gap-2">
        <Button variant="quiet" disabled={!changed || pending} onClick={() => { setDraft(toDraft(initial)); setSaved(false); }}>
          Reset
        </Button>
        <Button variant="accent" disabled={!valid || !changed} loading={pending} loadingLabel="Saving…" onClick={save}>
          Save new fare
        </Button>
      </div>
    </div>
  );
}
