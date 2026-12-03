"use client";

import {
  BOGO_BARANGAYS,
  PHASE1_BOGO,
  computeDeliveryFare,
  describeFareRates,
  pilotFareRates,
  validateFareRates,
  type FareRates,
} from "@norte/shared";
import { MapPin, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useOptimistic, useState, useTransition } from "react";

import {
  assignBarangaysAction,
  deleteFareZoneAction,
  saveFareZoneAction,
} from "@/app/(admin)/zones/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { FareSetup, FareZoneRow } from "@/lib/admin/fares";
import { cn } from "@/lib/utils";

/** Road km shown as worked examples under each rate card. */
const EXAMPLE_KM = [1, 3, 5, 8, 12];
/** Straight metres giving `km` road km (the fare adds × 1.3 for roads). */
const straightFor = (km: number) => Math.floor((km * 10_000) / 13);

const peso = (centavos: number) =>
  `₱${(centavos / 100).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;

/** Distinct, token-based markers so zones can be told apart in the list. */
const ZONE_DOT = ["bg-info", "bg-accent", "bg-success", "bg-warning", "bg-danger", "bg-ink-muted"];

type Draft = { name: string; base: string; includedKm: string; perKm: string };

const toDraft = (name: string, r: FareRates): Draft => ({
  name,
  base: String(r.baseFeeCentavos / 100),
  includedKm: String(r.includedMeters / 1000),
  perKm: String(r.perKmCentavos / 100),
});

function draftRates(d: Draft): FareRates | null {
  const base = Number(d.base);
  const km = Number(d.includedKm);
  const perKm = Number(d.perKm);
  if ([d.base, d.includedKm, d.perKm].some((v) => v.trim() === "") || [base, km, perKm].some((n) => !Number.isFinite(n)))
    return null;
  return {
    baseFeeCentavos: Math.round(base * 100),
    includedMeters: Math.round(km * 1000),
    perKmCentavos: Math.round(perKm * 100),
  };
}

/**
 * F3.3 — a service zone's fare zones: each a group of barangays with its own
 * base fee, included distance and per-km rate. The drop-off barangay's zone
 * prices the errand. Moves and edits show at once and roll back on failure.
 */
export function FareZonesEditor({ setup }: { setup: FareSetup }) {
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  const [assignment, moveOptimistic] = useOptimistic(
    setup.barangayZone,
    (state, move: { barangay: string; zoneId: string }) => ({ ...state, [move.barangay]: move.zoneId }),
  );

  // Every Bogo barangay, plus any assigned name not in the list.
  const barangays = useMemo(() => {
    const known = setup.serviceZoneSlug === PHASE1_BOGO.zoneSlug ? BOGO_BARANGAYS.map((b) => b.name) : [];
    return [...new Set([...known, ...Object.keys(setup.barangayZone)])].sort((a, b) => a.localeCompare(b));
  }, [setup]);

  const zoneIndex = new Map(setup.zones.map((z, i) => [z.id, i]));
  const counts = new Map<string, number>();
  for (const id of Object.values(assignment)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const unassigned = barangays.filter((b) => !assignment[b]).length;

  const move = (barangay: string, zoneId: string) => {
    setError(null);
    startTransition(async () => {
      moveOptimistic({ barangay, zoneId });
      const result = await assignBarangaysAction(zoneId, [barangay]);
      if (result.error) setError(`${barangay}: ${result.error}`);
    });
  };

  const visible = barangays.filter((b) => b.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <Card className="mt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Fare zones · {setup.serviceZoneName}</CardTitle>
          <p className="mt-1 max-w-2xl text-xs text-ink-muted">
            Group barangays into zones and set each zone&apos;s rates. The drop-off barangay&apos;s zone prices
            the errand: the base fee covers the first km, then the per-km rate, rounded up to ₱5. Distance is
            measured from the city centre to the customer&apos;s pin (× 1.3 for roads); with no pin the customer
            pays the base fee.
          </p>
        </div>
        {adding ? null : (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add fare zone
          </Button>
        )}
      </div>

      {setup.hasHub ? null : (
        <Notice tone="warning" title="No city-centre point set" className="mt-3">
          Per-km charges need the zone&apos;s fare hub. Until it is set, every errand pays the base fee.
        </Notice>
      )}
      {error ? (
        <Notice tone="danger" className="mt-3">
          {error}
        </Notice>
      ) : null}

      <div className="mt-4 grid gap-3 xl:grid-cols-2">
        {setup.zones.map((zone, i) => (
          <FareZoneCard
            key={zone.id}
            zone={zone}
            dotClass={ZONE_DOT[i % ZONE_DOT.length] ?? "bg-ink-muted"}
            barangayCount={counts.get(zone.id) ?? 0}
            canDelete={setup.zones.length > 1 && (counts.get(zone.id) ?? 0) === 0}
            serviceZoneSlug={setup.serviceZoneSlug}
            index={i}
          />
        ))}
        {adding ? (
          <FareZoneCard
            serviceZoneSlug={setup.serviceZoneSlug}
            dotClass="bg-surface-muted"
            barangayCount={0}
            canDelete={false}
            index={setup.zones.length}
            onDone={() => setAdding(false)}
          />
        ) : null}
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">Barangays</h3>
          <p className="text-xs text-ink-muted">
            {barangays.length} barangays
            {unassigned > 0 ? <span className="text-danger"> · {unassigned} not in a zone (they use the first zone)</span> : null}
          </p>
        </div>
        <label className="flex h-9 w-60 items-center gap-2 rounded-xl bg-surface-muted px-3 shadow-well focus-within:ring-4 focus-within:ring-info/15">
          <Search aria-hidden className="h-3.5 w-3.5 text-ink-subtle" />
          <span className="sr-only">Filter barangays</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter barangays"
            className="w-full bg-transparent text-xs text-ink outline-none placeholder:text-ink-subtle"
          />
        </label>
      </div>

      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {visible.map((barangay) => {
          const zoneId = assignment[barangay];
          const idx = zoneId ? zoneIndex.get(zoneId) : undefined;
          const pending = zoneId !== setup.barangayZone[barangay];
          return (
            <li
              key={barangay}
              className={cn(
                "flex items-center gap-2 rounded-xl bg-surface-card px-3 py-2 shadow-chip transition-opacity duration-fast",
                pending && "opacity-70",
              )}
            >
              <span
                aria-hidden
                className={cn("h-2.5 w-2.5 shrink-0 rounded-full", idx != null ? ZONE_DOT[idx % ZONE_DOT.length] : "bg-line")}
              />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink" title={barangay}>
                {barangay}
              </span>
              <select
                aria-label={`Fare zone for ${barangay}`}
                value={zoneId ?? ""}
                onChange={(e) => e.target.value && move(barangay, e.target.value)}
                className="h-8 max-w-[9rem] rounded-lg bg-surface-muted px-2 text-xs text-ink shadow-well outline-none focus:ring-4 focus:ring-info/15"
              >
                {zoneId ? null : <option value="">Not set</option>}
                {setup.zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
        {visible.length === 0 ? (
          <li className="col-span-full py-6 text-center text-xs text-ink-muted">No barangay matches “{query}”.</li>
        ) : null}
      </ul>
    </Card>
  );
}

/** One zone's name and rates, with worked fares that update as you type. */
function FareZoneCard({
  zone,
  serviceZoneSlug,
  dotClass,
  barangayCount,
  canDelete,
  index,
  onDone,
}: {
  zone?: FareZoneRow;
  serviceZoneSlug: string;
  dotClass: string;
  barangayCount: number;
  canDelete: boolean;
  index: number;
  /** New-zone card: called after save or cancel. */
  onDone?: () => void;
}) {
  const initial = zone ? toDraft(zone.name, zone) : toDraft("", pilotFareRates());
  const [draft, setDraft] = useState<Draft>(initial);
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Optimistic: the saved rates show as current the moment Save is pressed.
  const [saved, setSaved] = useOptimistic<Draft>(initial);

  const rates = draftRates(draft);
  const invalid = rates ? validateFareRates(rates) : "base_fee_invalid";
  const nameOk = draft.name.trim().length >= 2 && draft.name.trim().length <= 60;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const save = () => {
    if (!rates || invalid || !nameOk) return;
    setError(null);
    setAction("save");
    startTransition(async () => {
      setSaved(draft);
      const result = await saveFareZoneAction({
        serviceZoneSlug,
        fareZoneId: zone?.id ?? null,
        name: draft.name,
        rates,
      });
      setAction(null);
      if (result.error) {
        setError(result.error);
        return;
      }
      onDone?.();
    });
  };

  const remove = () => {
    if (!zone) return;
    setError(null);
    setAction("delete");
    startTransition(async () => {
      const result = await deleteFareZoneAction(zone.id);
      setAction(null);
      if (result.error) setError(result.error);
    });
  };

  return (
    <section
      className={cn(
        "animate-rise-in rounded-2xl bg-surface-card p-4 shadow-well",
        `stagger-${Math.min(index, 6)}`,
        action === "delete" && "opacity-50",
      )}
      aria-label={zone ? `Fare zone ${zone.name}` : "New fare zone"}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden className={cn("h-3 w-3 shrink-0 rounded-full", dotClass)} />
        <label className="min-w-0 flex-1">
          <span className="sr-only">Zone name</span>
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Zone name, e.g. Upland"
            autoFocus={!zone}
            className="w-full rounded-lg bg-transparent px-1 py-0.5 text-sm font-semibold text-ink outline-none hover:bg-surface-muted focus:bg-surface-muted focus:ring-4 focus:ring-info/15"
          />
        </label>
        {zone ? (
          <Badge tone="neutral" dot={false} className="tabular-nums">
            <MapPin aria-hidden className="h-3 w-3" />
            {barangayCount} barangay{barangayCount === 1 ? "" : "s"}
          </Badge>
        ) : null}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <RateInput label="Base fee" prefix="₱" value={draft.base} onChange={(v) => setDraft({ ...draft, base: v })} />
        <RateInput
          label="Covers first"
          suffix="km"
          step="0.5"
          value={draft.includedKm}
          onChange={(v) => setDraft({ ...draft, includedKm: v })}
        />
        <RateInput label="Then per km" prefix="₱" value={draft.perKm} onChange={(v) => setDraft({ ...draft, perKm: v })} />
      </div>

      {rates && !invalid ? (
        <>
          <p className="mt-2 text-xs text-ink-muted">{describeFareRates(rates)}, rounded up to ₱5</p>
          <dl className="mt-2 grid grid-cols-5 gap-1 rounded-xl bg-surface-lavender p-2 text-center shadow-well">
            {EXAMPLE_KM.map((km) => (
              <div key={km}>
                <dt className="text-[10px] text-ink-muted">{km} km</dt>
                <dd className="text-xs font-semibold tabular-nums text-ink">
                  {peso(computeDeliveryFare(rates, straightFor(km)).totalCentavos)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p role="alert" className="mt-2 text-xs text-danger">
          {invalid === "included_km_invalid"
            ? "Included distance must be 0–50 km."
            : invalid === "per_km_invalid"
              ? "Per-km rate must be ₱0–₱100."
              : "Base fee must be ₱0–₱1,000."}
        </p>
      )}

      {error ? (
        <p role="alert" className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex items-center gap-2">
        {zone && canDelete ? (
          <Button size="sm" variant="quiet" disabled={pending} loading={action === "delete"} onClick={remove}>
            <Trash2 aria-hidden />
            Delete
          </Button>
        ) : null}
        <div className="ml-auto flex gap-2">
          {(dirty && zone) || onDone ? (
            <Button
              size="sm"
              variant="quiet"
              disabled={pending}
              onClick={() => (onDone ? onDone() : setDraft(saved))}
            >
              {onDone ? "Cancel" : "Reset"}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant={zone ? "primary" : "accent"}
            disabled={!dirty || !nameOk || !!invalid || pending}
            loading={action === "save"}
            loadingLabel="Saving…"
            onClick={save}
          >
            {zone ? "Save rates" : "Create zone"}
          </Button>
        </div>
      </div>
    </section>
  );
}

function RateInput({
  label,
  prefix,
  suffix,
  step = "1",
  value,
  onChange,
}: {
  label: string;
  prefix?: string;
  suffix?: string;
  step?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium text-ink-muted">{label}</span>
      <span className="mt-1 flex h-9 items-center gap-1 rounded-xl bg-surface-muted px-2.5 shadow-well focus-within:bg-surface-card focus-within:ring-4 focus-within:ring-info/15">
        {prefix ? <span className="text-xs text-ink-muted">{prefix}</span> : null}
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step={step}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-w-0 bg-transparent text-sm font-semibold tabular-nums text-ink outline-none"
        />
        {suffix ? <span className="text-xs text-ink-muted">{suffix}</span> : null}
      </span>
    </label>
  );
}
