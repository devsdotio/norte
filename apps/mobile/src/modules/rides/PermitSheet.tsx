import { ridePermitNeedsExpiry } from "@norte/shared";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { DateField, KitButton, Notice, Sheet, color, space, type } from "@/components/kit";
import type { RidePermitChecklistRow } from "@/lib/ride-permits";

import { PERMIT_ICON } from "./catalog";

/** Permits run a few years; the picker offers this many years ahead (the same range as the license expiry). */
const EXPIRY_YEARS_AHEAD = 10;

/** One permit: its expiry date where it has one, then the in-app camera. */
export function PermitSheet({
  row,
  today,
  busy,
  error,
  onClose,
  onTakePhoto,
}: {
  /** null = closed. */
  row: RidePermitChecklistRow | null;
  /** YYYY-MM-DD in Manila. */
  today: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onTakePhoto: (expiresOn: string | null) => void;
}) {
  // Mounted per permit (keyed by the screen). A current date carries over to a retake; an expired one is chosen again.
  const [expiresOn, setExpiresOn] = useState(() =>
    row?.expiresOn && row.expiresOn >= today ? row.expiresOn : "",
  );

  if (!row) return null;
  const needsExpiry = ridePermitNeedsExpiry(row.kind);
  const thisYear = Number(today.slice(0, 4));
  const past = needsExpiry && expiresOn !== "" && expiresOn < today;
  const ready = !needsExpiry || (expiresOn !== "" && !past);

  return (
    <Sheet
      visible
      icon={PERMIT_ICON[row.kind]}
      title={row.label}
      hint={row.hint}
      onClose={onClose}
      actions={
        <KitButton
          label="Take photo"
          icon="camera"
          onPress={() => onTakePhoto(needsExpiry ? expiresOn : null)}
          loading={busy}
          disabled={!ready || busy}
        />
      }
    >
      {error ? <Notice>{error}</Notice> : null}
      {row.state === "rejected" && row.reviewNote ? (
        <View style={styles.gap}>
          <Notice>{`Not accepted: ${row.reviewNote}`}</Notice>
        </View>
      ) : null}
      {needsExpiry ? (
        <View style={styles.gap}>
          <DateField
            label="Expiry date"
            value={expiresOn}
            onChange={setExpiresOn}
            minYear={thisYear}
            maxYear={thisYear + EXPIRY_YEARS_AHEAD}
            defaultYear={thisYear + 1}
            placeholder="Choose the expiry date"
            hint="As printed on the permit."
            error={past ? "This permit has already expired. Upload a current one." : undefined}
          />
        </View>
      ) : null}
      <Text style={styles.note}>Taken with the in-app camera. Norte checks it before you can take rides.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { marginBottom: space.md },
  note: { ...type.caption, color: color.textMuted },
});
