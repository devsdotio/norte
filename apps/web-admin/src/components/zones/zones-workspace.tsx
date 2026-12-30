"use client";

import {
  PHASE1_BOGO,
  PricingModel,
  centavosToPhp,
  describeFare,
  describeServiceFee,
  distanceBasisLabels,
  pricingModelLabels,
  type FareConfig,
} from "@norte/shared";
import {
  Calculator,
  Check,
  Clock,
  History,
  MapPinned,
  Pencil,
  Percent,
  RotateCcw,
  Route,
  SlidersHorizontal,
} from "lucide-react";
import { useId, useMemo, useState } from "react";

import { peso, when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Details, KeyFacts, SheetSection, type DetailItem } from "@/components/ui/details";
import { inputClass, labelClass } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/notice";
import { TableCard, TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { FareEditorDialog, FeeGrid, type FarePreset } from "@/components/zones/fare-editor";
import type { FareVersion } from "@/lib/admin/fares";
import { simulateZoneQuote, type QuoteKind } from "@/lib/admin/zone-quote";
import type { ZoneListRow } from "@/lib/admin/zones";
import { cn } from "@/lib/utils";

export type ZoneWorkspaceItem = {
  zone: ZoneListRow;
  current: FareVersion | null;
  history: FareVersion[];
};

const kmLabel = (meters: number) => `${(meters / 1000).toLocaleString("en-PH", { maximumFractionDigits: 3 })} km`;

function fareRuleItems(config: FareConfig): DetailItem[] {
  const pricingDetails: DetailItem[] =
    config.pricingModel === PricingModel.Flat
      ? [["Fee per delivery", peso(config.baseFeeCentavos)]]
      : config.pricingModel === PricingModel.PerKm
        ? [
            ["Base fee", peso(config.baseFeeCentavos)],
            ["Included distance", kmLabel(config.includedMeters)],
            ["Each extra km", peso(config.perKmCentavos)],
          ]
        : [
            [
              "Distance bands",
              config.bands.length > 0
                ? config.bands.map((b) => `up to ${kmLabel(b.upToMeters)}: ${peso(b.feeCentavos)}`).join(" · ")
                : "None",
            ],
          ];

  return [
    ["Pricing model", pricingModelLabels[config.pricingModel]],
    ...pricingDetails,
    ["Distance measured from", distanceBasisLabels[config.distanceBasis]],
    ["Minimum fee", peso(config.minFeeCentavos)],
    ["Maximum fee", config.maxFeeCentavos == null ? "No cap" : peso(config.maxFeeCentavos)],
    ["Round up to", peso(config.roundingStepCentavos)],
    ["Longest delivery", kmLabel(config.maxDistanceMeters)],
    ["Shop, any nearby store", peso(config.noStoreFeeCentavos)],
    ["Road factor", `${config.roadFactorPermille / 1000}× straight line`],
    ["Shop service fee", describeServiceFee(config.serviceFeeBands)],
  ];
}

function QuoteTester({ config, zoneName }: { config: FareConfig; zoneName: string }) {
  const [kind, setKind] = useState<QuoteKind>("shop");
  const [distanceText, setDistanceText] = useState("3");
  const [budgetText, setBudgetText] = useState("500");
  const distId = useId();
  const budgetId = useId();

  const quote = useMemo(() => {
    const distanceKm = distanceText.trim() === "" ? Number.NaN : Number(distanceText);
    const goodsBudgetPhp = budgetText.trim() === "" ? 0 : Number(budgetText);
    return simulateZoneQuote(config, { distanceKm, goodsBudgetPhp, kind });
  }, [budgetText, config, distanceText, kind]);

  const commissionPct = Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100);

  return (
    <div className="mt-4 rounded-2xl bg-surface p-4 shadow-rim">
      <div className="flex flex-wrap items-end gap-3">
        <fieldset>
          <legend className={labelClass}>Service</legend>
          <div className="inline-flex h-10 items-center rounded-xl bg-surface-muted p-0.5 shadow-rim" role="radiogroup">
            {(
              [
                ["shop", "Shop"],
                ["delivery", "Delivery"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                onClick={() => setKind(value)}
                className={cn(
                  "h-full rounded-[10px] px-3 text-xs font-semibold transition-colors",
                  kind === value ? "bg-surface-card text-ink shadow-rim" : "text-ink-muted hover:text-ink",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="w-32">
          <label htmlFor={distId} className={labelClass}>
            Distance (km)
          </label>
          <input
            id={distId}
            inputMode="decimal"
            value={distanceText}
            onChange={(e) => setDistanceText(e.target.value)}
            placeholder="3"
            className={inputClass}
          />
        </div>

        {kind === "shop" ? (
          <div className="w-36">
            <label htmlFor={budgetId} className={labelClass}>
              Item budget (₱)
            </label>
            <input
              id={budgetId}
              inputMode="decimal"
              value={budgetText}
              onChange={(e) => setBudgetText(e.target.value)}
              placeholder="500"
              className={inputClass}
            />
          </div>
        ) : null}

        <p className="ml-auto text-xs text-ink-muted">Live test quote for {zoneName}</p>
      </div>

      {quote == null ? (
        <p className="mt-3 text-xs text-ink-muted">Enter a distance of 0 km or more to test the quote.</p>
      ) : !quote.served ? (
        <div className="mt-3 rounded-xl bg-warning-soft px-3.5 py-2.5 text-xs font-medium text-warning">
          Outside delivery range — {zoneName} serves up to{" "}
          {quote.maxDistanceKm.toLocaleString("en-PH", { maximumFractionDigits: 2 })} km.
        </div>
      ) : (
        <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-surface-card px-3.5 py-2.5 shadow-rim">
            <dt className="text-xs text-ink-muted">Delivery fee</dt>
            <dd className="mt-0.5 text-title tabular-nums text-ink">{peso(quote.deliveryFeeCentavos)}</dd>
          </div>
          <div className="rounded-xl bg-surface-card px-3.5 py-2.5 shadow-rim">
            <dt className="text-xs text-ink-muted">Shop service fee</dt>
            <dd className="mt-0.5 text-title tabular-nums text-ink">{peso(quote.serviceFeeCentavos)}</dd>
            <dd className="text-[11px] text-ink-muted">
              {kind === "shop" ? "100% to rider" : "Delivery has none"}
            </dd>
          </div>
          <div className="rounded-xl bg-surface-card px-3.5 py-2.5 shadow-rim">
            <dt className="text-xs text-ink-muted">Customer total fees</dt>
            <dd className="mt-0.5 text-title tabular-nums text-ink">{peso(quote.customerTotalFeesCentavos)}</dd>
            <dd className="text-[11px] text-ink-muted">Before goods &amp; vouchers</dd>
          </div>
          <div className="rounded-xl bg-info-soft px-3.5 py-2.5">
            <dt className="text-xs font-medium text-info-ink">Rider take-home</dt>
            <dd className="mt-0.5 text-title tabular-nums text-ink">{peso(quote.riderPayCentavos)}</dd>
            <dd className="text-[11px] text-info-ink">
              After {peso(quote.commissionCentavos)} commission ({commissionPct}%)
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}

/**
 * Unified Zones & Fares workspace:
 * - Scannable table (clicking a row opens the Zone Detail & History sheet)
 * - Single shared Fare Preview & Quote Tester card below the table
 * - Right-side Sheet for full rules + version history with "Restore in editor"
 * - Controlled Dialog for editing, reviewing, and confirming fare changes
 */
export function ZonesWorkspace({ items }: { items: ZoneWorkspaceItem[] }) {
  const zonesWithFare = useMemo(
    () => items.filter((item): item is ZoneWorkspaceItem & { current: FareVersion } => item.current !== null),
    [items],
  );
  const defaultQuoteZoneId =
    zonesWithFare.find((item) => item.zone.enabled)?.zone.id ?? zonesWithFare[0]?.zone.id ?? "";

  const [activeQuoteZoneId, setActiveQuoteZoneId] = useState(defaultQuoteZoneId);
  const [sheet, setSheet] = useState<{ zoneId: string; tab: "overview" | "history" } | null>(null);
  const [editor, setEditor] = useState<{ zoneId: string; preset?: FarePreset } | null>(null);

  const activeQuoteItem =
    zonesWithFare.find((item) => item.zone.id === activeQuoteZoneId) ?? zonesWithFare[0] ?? null;
  const sheetItem = sheet ? items.find((item) => item.zone.id === sheet.zoneId) ?? null : null;
  const editorItem = editor ? items.find((item) => item.zone.id === editor.zoneId) ?? null : null;

  return (
    <>
      <TableCard
        icon={MapPinned}
        title="Service zones"
        description="Click any zone row to inspect full rules and version history. Edit fares through the Change fare dialog."
      >
        {items.length === 0 ? (
          <EmptyState icon={MapPinned} title="No service zones">
            Bogo isn&apos;t set up on this database yet. Ask the Norte developers to finish the setup.
          </EmptyState>
        ) : (
          <TableFrame minWidth={780} label="Service zones">
            <thead className={tableHead}>
              <tr>
                <th>Zone</th>
                <th>Area &amp; phase</th>
                <th>Status</th>
                <th>Current fare</th>
                <th>Updated</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={tableBody}>
              {items.map(({ zone, current, history }) => (
                <tr key={zone.id}>
                  <td>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setSheet({ zoneId: zone.id, tab: "overview" })}
                      className="flex items-center gap-3 text-left after:absolute after:inset-0 after:content-['']"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-info-soft text-info-ink">
                        <MapPinned aria-hidden className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink">{zone.name}</span>
                        <span className="block text-xs text-ink-muted">{zone.slug}</span>
                      </span>
                    </button>
                  </td>
                  <td>
                    <span className="block text-ink">{zone.municipalityCode}</span>
                    <span className="block text-xs text-ink-muted">Phase {zone.phase}</span>
                  </td>
                  <td>
                    <Badge tone={zone.enabled ? "success" : "neutral"}>
                      {zone.enabled ? "Enabled" : "Disabled"}
                    </Badge>
                  </td>
                  <td>
                    <span className="block font-semibold text-ink">
                      {current
                        ? describeFare(current.config)
                        : `₱${centavosToPhp(zone.deliveryFeeCentavos).toLocaleString("en-PH")} flat`}
                    </span>
                    {current ? (
                      <span className="block text-xs text-ink-muted">
                        {distanceBasisLabels[current.config.distanceBasis]} ·{" "}
                        {describeServiceFee(current.config.serviceFeeBands)}
                      </span>
                    ) : null}
                  </td>
                  <td className="text-xs">
                    {current ? (
                      <>
                        <span className="block text-ink">{when(current.createdAt)}</span>
                        <span className="block text-ink-muted">{current.createdBy}</span>
                      </>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                  </td>
                  <td className={rowActions}>
                    {current ? (
                      <>
                        <Button
                          size="sm"
                          variant="quiet"
                          aria-haspopup="dialog"
                          onClick={() => setSheet({ zoneId: zone.id, tab: "history" })}
                        >
                          <History aria-hidden />
                          History ({history.length})
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-haspopup="dialog"
                          onClick={() => setEditor({ zoneId: zone.id })}
                        >
                          <Pencil aria-hidden />
                          Change fare
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </TableCard>

      {activeQuoteItem ? (
        <Card className="mt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle icon={Calculator}>Fare preview &amp; quote tester</CardTitle>
              <p className="mt-0.5 text-xs text-ink-muted">
                {activeQuoteItem.zone.name}: {describeFare(activeQuoteItem.current.config)} ·{" "}
                {describeServiceFee(activeQuoteItem.current.config.serviceFeeBands)}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {zonesWithFare.length > 1 ? (
                <div className="inline-flex rounded-xl bg-surface-muted p-0.5 shadow-rim" role="group" aria-label="Zone to preview">
                  {zonesWithFare.map((item) => (
                    <button
                      key={item.zone.id}
                      type="button"
                      aria-pressed={item.zone.id === activeQuoteItem.zone.id}
                      onClick={() => setActiveQuoteZoneId(item.zone.id)}
                      className={cn(
                        "rounded-[10px] px-2.5 py-1 text-xs font-semibold transition-colors",
                        item.zone.id === activeQuoteItem.zone.id
                          ? "bg-surface-card text-ink shadow-rim"
                          : "text-ink-muted hover:text-ink",
                      )}
                    >
                      {item.zone.name}
                    </button>
                  ))}
                </div>
              ) : null}
              <Button
                size="sm"
                variant="quiet"
                aria-haspopup="dialog"
                onClick={() => setSheet({ zoneId: activeQuoteItem.zone.id, tab: "overview" })}
              >
                Inspect rules
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-haspopup="dialog"
                onClick={() => setEditor({ zoneId: activeQuoteItem.zone.id })}
              >
                <Pencil aria-hidden />
                Change fare
              </Button>
            </div>
          </div>

          <div className="mt-4">
            <FeeGrid
              config={activeQuoteItem.current.config}
              label={`Fee by distance for ${activeQuoteItem.zone.name}`}
            />
          </div>

          <QuoteTester config={activeQuoteItem.current.config} zoneName={activeQuoteItem.zone.name} />
        </Card>
      ) : null}

      {sheet && sheetItem ? (
        <Modal
          side
          size="lg"
          icon={<MapPinned />}
          title={sheetItem.zone.name}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <span>
                {sheetItem.zone.slug} · {sheetItem.zone.municipalityCode} · Phase {sheetItem.zone.phase}
              </span>
              <Badge tone={sheetItem.zone.enabled ? "success" : "neutral"}>
                {sheetItem.zone.enabled ? "Enabled" : "Disabled"}
              </Badge>
            </span>
          }
          onClose={() => setSheet(null)}
          footer={
            <>
              <Button variant="quiet" onClick={() => setSheet(null)}>
                Close
              </Button>
              {sheetItem.current ? (
                <Button
                  variant="accent"
                  onClick={() => {
                    const zoneId = sheetItem.zone.id;
                    setSheet(null);
                    setEditor({ zoneId });
                  }}
                >
                  <Pencil aria-hidden />
                  Change fare
                </Button>
              ) : null}
            </>
          }
        >
          <div className="mb-5 flex gap-1 rounded-2xl bg-surface-muted p-1 shadow-rim" role="tablist" aria-label="Zone details">
            {(
              [
                ["overview", "Overview & rules"],
                ["history", `History (${sheetItem.history.length})`],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={sheet.tab === tab}
                onClick={() => setSheet({ zoneId: sheetItem.zone.id, tab })}
                className={cn(
                  "flex-1 rounded-xl px-3 py-2 text-xs font-semibold transition-colors",
                  sheet.tab === tab ? "bg-surface-card text-ink shadow-rim" : "text-ink-muted hover:text-ink",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {sheet.tab === "overview" ? (
            sheetItem.current ? (
              <div>
                <KeyFacts
                  items={[
                    {
                      icon: SlidersHorizontal,
                      label: "Pricing model",
                      value: pricingModelLabels[sheetItem.current.config.pricingModel],
                    },
                    {
                      icon: Route,
                      label: "Longest delivery",
                      value: kmLabel(sheetItem.current.config.maxDistanceMeters),
                    },
                    {
                      icon: History,
                      label: "Versions saved",
                      value: String(sheetItem.history.length),
                      note: when(sheetItem.current.createdAt),
                    },
                  ]}
                />

                <div className="mt-5">
                  <SheetSection icon={Route} title="Delivery fee by distance">
                    <FeeGrid
                      config={sheetItem.current.config}
                      label={`Fee by distance for ${sheetItem.zone.name}`}
                    />
                  </SheetSection>

                  <SheetSection icon={SlidersHorizontal} title="Fare rules & limits">
                    <Details items={fareRuleItems(sheetItem.current.config)} />
                  </SheetSection>

                  <SheetSection icon={Percent} title="Commission">
                    <p className="text-sm text-ink-muted">
                      Norte takes{" "}
                      <span className="font-semibold text-ink">
                        {Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}%
                      </span>{" "}
                      of each delivery fee. Shop service fees go 100% to the rider. Errands already quoted keep the
                      fare version they were priced with.
                    </p>
                  </SheetSection>
                </div>
              </div>
            ) : (
              <EmptyState icon={Clock} title="No fare rules yet">
                This zone falls back to its flat base fee of ₱
                {centavosToPhp(sheetItem.zone.deliveryFeeCentavos).toLocaleString("en-PH")}.
              </EmptyState>
            )
          ) : sheetItem.history.length === 0 ? (
            <p className="flex items-center gap-2 rounded-xl bg-surface px-3.5 py-3 text-sm text-ink-muted">
              <History aria-hidden className="h-4 w-4 shrink-0" />
              Nothing recorded yet.
            </p>
          ) : (
            <ol>
              {sheetItem.history.map((version, idx) => (
                <li
                  key={version.id}
                  className="relative flex gap-3 pb-5 last:pb-0 before:absolute before:bottom-0 before:left-3.5 before:top-7 before:w-px before:bg-line last:before:hidden"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                      idx === 0 ? "bg-success-soft text-success" : "bg-info-soft text-info-ink",
                    )}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">
                          {describeFare(version.config)}{" "}
                          {idx === 0 ? <Badge tone="success">Current</Badge> : null}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {when(version.createdAt)} · {version.createdBy}
                        </p>
                      </div>
                      {idx > 0 && sheetItem.current ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const zoneId = sheetItem.zone.id;
                            const sourceLabel = `${when(version.createdAt)} (${version.createdBy})`;
                            setSheet(null);
                            setEditor({ zoneId, preset: { config: version.config, sourceLabel } });
                          }}
                        >
                          <RotateCcw aria-hidden />
                          Restore in editor
                        </Button>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {distanceBasisLabels[version.config.distanceBasis]} ·{" "}
                      {describeServiceFee(version.config.serviceFeeBands)}
                    </p>
                    {version.note ? (
                      <p className="mt-1.5 break-words rounded-xl bg-surface px-3 py-2 text-xs text-ink-muted">
                        &ldquo;{version.note}&rdquo;
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Modal>
      ) : null}

      {editor && editorItem?.current ? (
        <FareEditorDialog
          key={`${editorItem.zone.id}-${editorItem.current.id}-${editor.preset?.sourceLabel ?? "current"}`}
          zoneId={editorItem.zone.id}
          zoneName={editorItem.zone.name}
          versionId={editorItem.current.id}
          initial={editorItem.current.config}
          preset={editor.preset}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </>
  );
}
