"use client";

import {
  PHASE1_BOGO,
  PricingModel,
  RideType,
  computeRideFare,
  pricingModelLabels,
  validateRideFareConfig,
  type RideFareConfig,
} from "@norte/shared";
import { Bike, CarTaxiFront, Pencil, Plus, ReceiptText, Settings2, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { saveZoneRideFareAction, saveZoneRideSettingsAction } from "@/app/(admin)/zones/actions";
import { peso, when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { FARE_REASON_MAX, FARE_REASON_MIN, fareReasonLength } from "@/lib/admin/fare-review";
import {
  RIDE_FARE_PREVIEW_METERS,
  parsePercentToPermille,
  permilleToPercentText,
  rideTypeLabels,
} from "@/lib/admin/ride-limits";
import type { ZoneRide } from "@/lib/admin/rides";
import { cn } from "@/lib/utils";

const rideIcon = { tricycle: CarTaxiFront, motorcycle: Bike } as const;

/** One passenger, a regular trip, no discount: the fare a 3 km ride costs. */
function previewFare(type: RideType, config: RideFareConfig): number | null {
  return (
    computeRideFare(config, {
      type,
      meters: RIDE_FARE_PREVIEW_METERS,
      passengers: 1,
      passengerLimit: 1,
      trip: "regular",
      discountedPassengers: 0,
      discountPermille: 0,
    })?.fareCentavos ?? null
  );
}

const previewKm = RIDE_FARE_PREVIEW_METERS / 1000;

/** Why a type can't be switched on yet, or null when it can. */
function switchOnBlocker(type: RideType, hasFare: boolean, authorized: boolean): string | null {
  if (!hasFare) return "Set the fare first.";
  if (type === RideType.Motorcycle && !authorized) return "Needs Norte's LTFRB authorisation for this zone.";
  return null;
}

/**
 * F4.1 / F4.5 — a zone's passenger rides, one row per type: the switch, authorisation (motorcycle), commission and
 * the official fare. Every change asks for the zone's name, as fare changes do. Nobody can book a ride yet.
 */
export function ZoneRidesCard({ zoneId, zoneName, rides }: { zoneId: string; zoneName: string; rides: ZoneRide[] }) {
  return (
    <Card className="mt-4">
      <CardTitle icon={CarTaxiFront}>Passenger rides: {zoneName}</CardTitle>
      <p className="mt-1 text-xs text-ink-muted">
        Off until you switch a type on. A type needs its official fare first; motorcycle taxis also need Norte&apos;s
        LTFRB authorisation. Booking isn&apos;t open in the app yet.
      </p>
      <div className="mt-4">
        <TableFrame boxed minWidth={760} label={`Passenger rides in ${zoneName}`}>
          <thead className={tableHead}>
            <tr>
              <th>Type</th>
              <th>Status</th>
              <th>Commission</th>
              <th>Fare</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className={tableBody}>
            {rides.map((ride) => (
              <RideRow key={ride.type} zoneId={zoneId} zoneName={zoneName} ride={ride} />
            ))}
          </tbody>
        </TableFrame>
      </div>
    </Card>
  );
}

function RideRow({ zoneId, zoneName, ride }: { zoneId: string; zoneName: string; ride: ZoneRide }) {
  const [dialog, setDialog] = useState<"settings" | "fare" | null>(null);
  const Icon = rideIcon[ride.type];
  const fare = ride.currentFare ? previewFare(ride.type, ride.currentFare) : null;
  const blocker = switchOnBlocker(ride.type, ride.currentFare != null, ride.settings.platformAuthorized);
  return (
    <tr>
      <td>
        <span className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-info-soft text-info-ink">
            <Icon aria-hidden className="h-4 w-4" />
          </span>
          <span className="font-semibold">{rideTypeLabels[ride.type]}</span>
        </span>
      </td>
      <td>
        <span className="flex flex-wrap gap-1.5">
          <Badge tone={ride.settings.enabled ? "success" : "neutral"}>{ride.settings.enabled ? "On" : "Off"}</Badge>
          {ride.type === RideType.Motorcycle ? (
            <Badge tone={ride.settings.platformAuthorized ? "info" : "warning"}>
              {ride.settings.platformAuthorized ? "LTFRB authorised" : "Not authorised"}
            </Badge>
          ) : null}
        </span>
        {!ride.settings.enabled && blocker ? <span className="mt-1 block text-xs text-ink-muted">{blocker}</span> : null}
      </td>
      <td className="tabular-nums">{permilleToPercentText(ride.settings.commissionPermille)}</td>
      <td>
        {ride.currentFare ? (
          <>
            <span className="block font-semibold">
              {previewKm} km: {fare == null ? "—" : peso(fare)}
              {ride.currentFare.perPassenger ? " per passenger" : ""}
            </span>
            <span className="block text-xs text-ink-muted">{ride.currentFare.sourceReference}</span>
            {ride.fareCreatedAt ? (
              <span className="block text-xs text-ink-muted" suppressHydrationWarning>
                Since {when(ride.fareCreatedAt)}
              </span>
            ) : null}
          </>
        ) : (
          <Badge tone="warning">No fare yet</Badge>
        )}
      </td>
      <td className={rowActions}>
        <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setDialog("settings")}>
          <Settings2 aria-hidden />
          Settings
        </Button>
        <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setDialog("fare")}>
          <Pencil aria-hidden />
          {ride.currentFare ? "Edit fare" : "Set fare"}
        </Button>
        {dialog === "settings" ? (
          <RideSettingsDialog zoneId={zoneId} zoneName={zoneName} ride={ride} onClose={() => setDialog(null)} />
        ) : null}
        {dialog === "fare" ? (
          <RideFareDialog zoneId={zoneId} zoneName={zoneName} ride={ride} onClose={() => setDialog(null)} />
        ) : null}
      </td>
    </tr>
  );
}

function ConfirmZoneName({ zoneName, value, onChange }: { zoneName: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        Type <span className="font-mono">{zoneName}</span> to confirm
      </label>
      <input
        id={id}
        value={value}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex items-start gap-2.5 rounded-xl bg-surface-muted p-3",
        disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer",
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-info"
      />
      <span>
        <span className="block text-xs font-semibold text-ink">{label}</span>
        <span className="block text-xs text-ink-muted">{hint}</span>
      </span>
    </label>
  );
}

function RideSettingsDialog({
  zoneId,
  zoneName,
  ride,
  onClose,
}: {
  zoneId: string;
  zoneName: string;
  ride: ZoneRide;
  onClose: () => void;
}) {
  const id = useId();
  const isMotorcycle = ride.type === RideType.Motorcycle;
  const [enabled, setEnabled] = useState(ride.settings.enabled);
  const [authorized, setAuthorized] = useState(ride.settings.platformAuthorized);
  const [commission, setCommission] = useState(String(ride.settings.commissionPermille / 10));
  const [confirm, setConfirm] = useState("");

  const blocker = switchOnBlocker(ride.type, ride.currentFare != null, authorized);
  // Taking the authorisation away switches a motorcycle off with it.
  const effectiveEnabled = enabled && blocker == null;
  const parsed = parsePercentToPermille(commission, PHASE1_BOGO.rideCommissionPermilleMax);
  const problem =
    "error" in parsed ? parsed.error : confirm.trim() !== zoneName ? `Type ${zoneName} to confirm.` : null;

  return (
    <FormDialog
      size="lg"
      icon={<Settings2 />}
      title={`${rideTypeLabels[ride.type]} rides in ${zoneName}`}
      description="Saved with your name. Booking isn't open in the app yet."
      submitLabel="Save"
      canSubmit={problem === null}
      problem={problem}
      action={async () =>
        "error" in parsed
          ? { error: parsed.error }
          : saveZoneRideSettingsAction({
              zoneId,
              type: ride.type,
              enabled: effectiveEnabled,
              platformAuthorized: isMotorcycle ? authorized : false,
              commissionPermille: parsed.permille,
              confirmZoneName: confirm,
            })
      }
      success="Saved."
      onClose={onClose}
    >
      <div className="grid gap-4">
        {isMotorcycle ? (
          <Toggle
            label="Norte has LTFRB authorisation"
            hint="Tick only when Norte holds the motorcycle-taxi authorisation for this zone."
            checked={authorized}
            onChange={setAuthorized}
          />
        ) : null}
        <Toggle
          label="Switched on"
          hint={blocker ?? "Riders with approved permits can take these rides once booking opens."}
          checked={effectiveEnabled}
          disabled={blocker != null}
          onChange={setEnabled}
        />
        <div>
          <label htmlFor={`${id}-commission`} className={labelClass}>
            Commission (%)
          </label>
          <input
            id={`${id}-commission`}
            inputMode="decimal"
            value={commission}
            autoComplete="off"
            aria-invalid={"error" in parsed}
            onChange={(e) => setCommission(e.target.value)}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink-muted">
            Of the fare after any discount, 0 to {PHASE1_BOGO.rideCommissionPermilleMax / 10}%. Default{" "}
            {permilleToPercentText(PHASE1_BOGO.rideCommissionPermilleDefault)}.
          </p>
        </div>
        <ConfirmZoneName zoneName={zoneName} value={confirm} onChange={setConfirm} />
      </div>
    </FormDialog>
  );
}

/** Text the admin types, kept as text so a half-typed number is not lost. */
type FareDraft = {
  pricingModel: PricingModel;
  base: string;
  includedKm: string;
  perKm: string;
  bands: { upToKm: string; fee: string }[];
  rounding: string;
  maxKm: string;
  special: string;
  source: string;
};

const pesoText = (centavos: number) => String(centavos / 100);
const kmText = (meters: number) => String(meters / 1000);
/** NaN for blank or non-numeric text, so validation names the field. */
const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const toCentavos = (text: string) => Math.round(num(text) * 100);
const toMeters = (text: string) => Math.round(num(text) * 1000);

function toDraft(c: RideFareConfig | null): FareDraft {
  if (!c) {
    return {
      pricingModel: PricingModel.PerKm,
      base: "",
      includedKm: "",
      perKm: "",
      bands: [],
      rounding: "1",
      maxKm: "20",
      special: "",
      source: "",
    };
  }
  return {
    pricingModel: c.pricingModel,
    base: pesoText(c.baseFeeCentavos),
    includedKm: kmText(c.includedMeters),
    perKm: pesoText(c.perKmCentavos),
    bands: c.bands.map((b) => ({ upToKm: kmText(b.upToMeters), fee: pesoText(b.feeCentavos) })),
    rounding: pesoText(c.roundingStepCentavos),
    maxKm: kmText(c.maxDistanceMeters),
    special: c.specialTripFeeCentavos == null ? "" : pesoText(c.specialTripFeeCentavos),
    source: c.sourceReference,
  };
}

function toConfig(type: RideType, d: FareDraft): RideFareConfig {
  return {
    pricingModel: d.pricingModel,
    baseFeeCentavos: d.pricingModel === PricingModel.Bands ? 0 : toCentavos(d.base),
    includedMeters: d.pricingModel === PricingModel.PerKm ? (d.includedKm.trim() === "" ? 0 : toMeters(d.includedKm)) : 0,
    perKmCentavos: d.pricingModel === PricingModel.PerKm ? toCentavos(d.perKm) : 0,
    bands:
      d.pricingModel === PricingModel.Bands
        ? d.bands.map((b) => ({ upToMeters: toMeters(b.upToKm), feeCentavos: toCentavos(b.fee) }))
        : [],
    roundingStepCentavos: toCentavos(d.rounding),
    maxDistanceMeters: toMeters(d.maxKm),
    // Tricycle fares are per passenger; a motorcycle fare is for the ride and has no special trip.
    perPassenger: type === RideType.Tricycle,
    specialTripFeeCentavos: type === RideType.Tricycle && d.special.trim() !== "" ? toCentavos(d.special) : null,
    sourceReference: d.source,
  };
}

function NumberField({
  label,
  unit,
  value,
  onChange,
  hint,
  placeholder,
}: {
  label: string;
  unit?: string;
  value: string;
  onChange: (v: string) => void;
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
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={inputClass}
      />
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs leading-snug text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The official fare for one ride type (F4.5): from the ordinance (tricycle) or LTFRB circular (motorcycle), with
 * that source named, a reason, and the zone's name typed to confirm, as zone fare changes do. Every save appends a
 * version; `validateRideFareConfig` checks it here so ops see plain messages, and the server checks it again.
 */
function RideFareDialog({
  zoneId,
  zoneName,
  ride,
  onClose,
}: {
  zoneId: string;
  zoneName: string;
  ride: ZoneRide;
  onClose: () => void;
}) {
  const noteId = useId();
  const sourceId = useId();
  const isTricycle = ride.type === RideType.Tricycle;
  const [draft, setDraft] = useState<FareDraft>(() => toDraft(ride.currentFare));
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState("");
  const set = <K extends keyof FareDraft>(key: K, value: FareDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const config = useMemo(() => toConfig(ride.type, draft), [ride.type, draft]);
  const errors = useMemo(() => validateRideFareConfig(ride.type, config), [ride.type, config]);
  const fare = errors.length === 0 ? previewFare(ride.type, config) : null;
  const special =
    errors.length === 0 && isTricycle && config.specialTripFeeCentavos != null
      ? computeRideFare(config, {
          type: ride.type,
          meters: RIDE_FARE_PREVIEW_METERS,
          passengers: 1,
          passengerLimit: 1,
          trip: "special",
          discountedPassengers: 0,
          discountPermille: 0,
        })?.fareCentavos ?? null
      : null;
  const reasonLength = fareReasonLength(note);

  const problem =
    errors[0] ??
    (reasonLength < FARE_REASON_MIN
      ? `Write why you're changing the fare (${FARE_REASON_MIN - reasonLength} more characters).`
      : reasonLength > FARE_REASON_MAX
        ? `Keep the reason under ${FARE_REASON_MAX} characters.`
        : confirm.trim() !== zoneName
          ? `Type ${zoneName} to confirm.`
          : null);

  return (
    <FormDialog
      size="xl"
      icon={<ReceiptText />}
      title={`${ride.currentFare ? "Change" : "Set"} the ${rideTypeLabels[ride.type].toLowerCase()} fare for ${zoneName}`}
      description="Enter the official fare as published. Saved as a new version with your name."
      submitLabel="Save fare"
      canSubmit={problem === null}
      problem={problem}
      action={() =>
        saveZoneRideFareAction({
          zoneId,
          type: ride.type,
          config,
          note,
          expectedVersionId: ride.fareVersionId,
          confirmZoneName: confirm,
        })
      }
      success="Fare saved."
      onClose={onClose}
    >
      <div className="grid gap-5">
        <div>
          <label htmlFor={sourceId} className={labelClass}>
            Source {isTricycle ? "ordinance" : "circular"}
          </label>
          <input
            id={sourceId}
            value={draft.source}
            maxLength={250}
            autoComplete="off"
            placeholder={isTricycle ? "e.g. Bogo City Ord. No. __, s. 2025" : "e.g. LTFRB MC No. __, s. 2025"}
            onChange={(e) => set("source", e.target.value)}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink-muted">Required. The number and year, so anyone can check the fare.</p>
        </div>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ink">Pricing model</legend>
          <div className="flex flex-wrap gap-1.5" role="radiogroup">
            {(Object.keys(pricingModelLabels) as PricingModel[]).map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={draft.pricingModel === key}
                onClick={() => {
                  set("pricingModel", key);
                  if (key === PricingModel.Bands && draft.bands.length === 0) {
                    set("bands", [{ upToKm: draft.maxKm, fee: draft.base }]);
                  }
                }}
                className={cn(
                  "h-9 rounded-xl px-3 text-xs font-semibold transition duration-fast",
                  draft.pricingModel === key
                    ? "bg-primary text-primary-fg"
                    : "bg-surface-muted text-ink-muted shadow-rim hover:text-ink",
                )}
              >
                {pricingModelLabels[key]}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-3">
          {draft.pricingModel !== PricingModel.Bands ? (
            <NumberField
              label={draft.pricingModel === PricingModel.Flat ? "Fare" : "Base fare"}
              unit="₱"
              value={draft.base}
              onChange={(v) => set("base", v)}
              hint={isTricycle ? "Per passenger" : "Per ride"}
            />
          ) : null}
          {draft.pricingModel === PricingModel.PerKm ? (
            <>
              <NumberField
                label="Base fare covers"
                unit="km"
                value={draft.includedKm}
                onChange={(v) => set("includedKm", v)}
                hint="0 = charge every km"
              />
              <NumberField label="Each extra km" unit="₱" value={draft.perKm} onChange={(v) => set("perKm", v)} />
            </>
          ) : null}
          <NumberField
            label="Round up to"
            unit="₱"
            value={draft.rounding}
            onChange={(v) => set("rounding", v)}
            hint="e.g. 1 = nearest ₱1"
          />
          <NumberField
            label="Longest ride"
            unit="km"
            value={draft.maxKm}
            onChange={(v) => set("maxKm", v)}
            hint="No fare beyond this"
          />
          {isTricycle ? (
            <NumberField
              label="Special trip fee"
              unit="₱"
              value={draft.special}
              onChange={(v) => set("special", v)}
              placeholder="Not offered"
              hint="Added once when a passenger takes the whole tricycle. Empty = not offered."
            />
          ) : null}
        </div>

        {draft.pricingModel === PricingModel.Bands ? (
          <div>
            <p className="mb-1 text-xs font-semibold text-ink">Bands</p>
            <ul className="space-y-2">
              {draft.bands.map((band, i) => (
                <li key={i} className="flex items-end gap-2">
                  <div className="flex-1">
                    <NumberField
                      label={`Band ${i + 1}: up to`}
                      unit="km"
                      value={band.upToKm}
                      onChange={(v) => set("bands", draft.bands.map((b, j) => (j === i ? { ...b, upToKm: v } : b)))}
                    />
                  </div>
                  <div className="flex-1">
                    <NumberField
                      label="Fare"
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

        <div className="rounded-2xl bg-surface-muted/60 p-3" aria-live="polite">
          <p className="text-xs font-semibold text-ink">Preview</p>
          {errors.length > 0 ? (
            <ul className="mt-1 space-y-0.5 text-xs text-danger">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-ink">
              A {previewKm} km ride: <span className="font-semibold">{fare == null ? "no fare" : peso(fare)}</span>
              {isTricycle ? " per passenger" : ""}
              {special != null ? `; special trip ${peso(special)}` : ""}. Before any discount.
            </p>
          )}
        </div>

        <div>
          <label htmlFor={noteId} className={labelClass}>
            Why the change
          </label>
          <textarea
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={FARE_REASON_MAX + 50}
            placeholder="e.g. New city ordinance from January."
            className={textareaClass}
          />
        </div>

        <ConfirmZoneName zoneName={zoneName} value={confirm} onChange={setConfirm} />
      </div>
    </FormDialog>
  );
}
