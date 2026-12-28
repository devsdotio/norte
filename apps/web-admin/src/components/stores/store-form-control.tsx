"use client";

import { STORE_CATEGORY_LABELS, STORE_CATEGORY_VALUES, STORE_RULES, checkStoreInput, type StoreCategory } from "@norte/shared";
import { ExternalLink, Pencil, Plus, Store } from "lucide-react";
import { useId, useState } from "react";

import { saveStoreAction } from "@/app/(admin)/stores/actions";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { mapsLink, parseStorePin, splitPastedPin } from "@/lib/admin/store-form";
import type { AdminStoreRow } from "@/lib/admin/stores";

/** Add a store (listed at once) or edit one (F2.7). Ops check the pin on Google Maps before saving. */
export function StoreFormControl({ store }: { store?: AdminStoreRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {store ? (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Pencil aria-hidden />
          Edit
        </Button>
      ) : (
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus aria-hidden />
          Add store
        </Button>
      )}
      {open ? <StoreDialog store={store} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function StoreDialog({ store, onClose }: { store?: AdminStoreRow; onClose: () => void }) {
  const id = useId();
  const [name, setName] = useState(store?.name ?? "");
  const [category, setCategory] = useState<StoreCategory | "">(store?.category ?? "");
  const [lat, setLat] = useState(store?.pin ? String(store.pin.lat) : "");
  const [lng, setLng] = useState(store?.pin ? String(store.pin.lng) : "");
  const [note, setNote] = useState(store?.note ?? "");
  const [hours, setHours] = useState(store?.hours ?? "");

  const input = checkStoreInput({ name, category: category === "" ? null : category, note, hours });
  const pin = parseStorePin(lat, lng);
  const problem = "error" in input ? input.error : "error" in pin ? pin.error : null;
  const touched = name !== "" || lat !== "" || lng !== "";

  return (
    <FormDialog
      icon={<Store />}
      title={store ? "Edit store" : "Add a store"}
      description={
        store ? store.name : "Listed at once: every customer in the zone can pick it. The zone comes from the pin."
      }
      submitLabel={store ? "Save store" : "Add store"}
      canSubmit={problem == null}
      problem={touched ? problem : null}
      action={async () => {
        if ("error" in input) return { error: input.error };
        if ("error" in pin) return { error: pin.error };
        return saveStoreAction({
          storeId: store?.id ?? null,
          name: input.store.name,
          category: input.store.category,
          pin: pin.pin,
          note: input.store.note ?? "",
          hours: input.store.hours ?? "",
        });
      }}
      success={store ? "Store saved." : "Store added and listed."}
      onClose={onClose}
    >
      <div className="grid gap-5">
        <div>
          <label htmlFor={`${id}-name`} className={labelClass}>
            Name
          </label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={STORE_RULES.nameMaxChars}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Bogo Fresh Mart"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${id}-category`} className={labelClass}>
            Kind of store
          </label>
          <select
            id={`${id}-category`}
            value={category}
            onChange={(e) => setCategory(e.target.value as StoreCategory | "")}
            className={inputClass}
          >
            <option value="">Choose…</option>
            {STORE_CATEGORY_VALUES.map((value) => (
              <option key={value} value={value}>
                {STORE_CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${id}-lat`} className={labelClass}>
              Latitude
            </label>
            <input
              id={`${id}-lat`}
              inputMode="decimal"
              value={lat}
              onChange={(e) => {
                const pasted = splitPastedPin(e.target.value);
                if (pasted) {
                  setLat(pasted.lat);
                  setLng(pasted.lng);
                } else setLat(e.target.value);
              }}
              placeholder="11.0517"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor={`${id}-lng`} className={labelClass}>
              Longitude
            </label>
            <input
              id={`${id}-lng`}
              inputMode="decimal"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              placeholder="124.0057"
              className={inputClass}
            />
          </div>
          <p className="col-span-2 text-xs text-ink-muted">
            Paste &ldquo;11.0517, 124.0057&rdquo; from Google Maps into Latitude to fill both.{" "}
            {"pin" in pin ? (
              <a className="inline-flex items-center gap-1 font-semibold text-info-ink underline" href={mapsLink(pin.pin)} target="_blank" rel="noreferrer">
                Check the pin on Google Maps
                <ExternalLink className="size-3" aria-hidden />
              </a>
            ) : null}
          </p>
        </div>
        <div>
          <label htmlFor={`${id}-note`} className={labelClass}>
            Landmark (optional)
          </label>
          <input
            id={`${id}-note`}
            value={note}
            maxLength={STORE_RULES.noteMaxChars}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. across the plaza"
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink-muted">Customers and riders see this.</p>
        </div>
        <div>
          <label htmlFor={`${id}-hours`} className={labelClass}>
            Usual hours (optional)
          </label>
          <input
            id={`${id}-hours`}
            value={hours}
            maxLength={STORE_RULES.hoursMaxChars}
            onChange={(e) => setHours(e.target.value)}
            placeholder="e.g. 7 AM – 9 PM"
            className={inputClass}
          />
        </div>
      </div>
    </FormDialog>
  );
}
