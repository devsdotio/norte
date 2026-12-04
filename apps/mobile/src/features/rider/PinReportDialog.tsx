import {
  PIN_REPORT_NOTE_MAX_CHARS,
  type PinKind,
  pinLabel,
  reportablePins,
} from "@norte/shared";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Dialog, KitButton, OptionCard, TextField, space } from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";

type PinReportDialogProps = {
  /** The job being reported; null hides the dialog. */
  job: ErrandRow | null;
  /** Pins already reported on this job. */
  reported: PinKind[];
  busy: boolean;
  onSubmit: (pin: PinKind, note: string) => void;
  onClose: () => void;
};

/**
 * "Pin was wrong" (ADR-031): the rider says which pin and, if they like, what
 * was wrong. The fee stays as quoted; ops follows up with the customer.
 */
export function PinReportDialog({ job, reported, busy, onSubmit, onClose }: PinReportDialogProps) {
  const pins = job ? reportablePins(job.kind, job.pickupPoint != null).filter((p) => !reported.includes(p)) : [];
  const [pin, setPin] = useState<PinKind | null>(null);
  const [note, setNote] = useState("");

  // Fresh form for each job; one pin left is picked for the rider.
  useEffect(() => {
    setPin(pins.length === 1 ? (pins[0] ?? null) : null);
    setNote("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id]);

  return (
    <Dialog
      visible={job != null}
      icon="flag-outline"
      title="Which pin was wrong?"
      body="Your fee stays the same. Norte will look into it and follow up with the customer."
      onDismiss={busy ? undefined : onClose}
      actions={
        <>
          <KitButton
            label="Send report"
            icon="send"
            onPress={() => pin && onSubmit(pin, note)}
            loading={busy}
            disabled={busy || pin == null}
          />
          <KitButton variant="quiet" label="Cancel" onPress={onClose} disabled={busy} />
        </>
      }
    >
      {job ? (
        <View style={{ alignSelf: "stretch", gap: space.sm, marginTop: space.md }}>
          {pins.map((p) => (
            <OptionCard
              key={p}
              icon={p === "dropoff" ? "home-outline" : "storefront-outline"}
              title={pinLabel(p, job.kind)}
              selected={pin === p}
              onPress={() => setPin(p)}
            />
          ))}
          <TextField
            label="What was wrong? (optional)"
            value={note}
            onChangeText={setNote}
            maxLength={PIN_REPORT_NOTE_MAX_CHARS}
            placeholder="e.g. The store is across the bridge"
            multiline
          />
        </View>
      ) : null}
    </Dialog>
  );
}
