import { RideType, TRICYCLE_MAX_PASSENGERS } from "@norte/shared";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Chip, KitButton, Notice, OptionCard, Sheet, color, space, type } from "@/components/kit";
import {
  applicationChanges,
  applyRideType,
  type ApplyRideTypeInput,
  type FranchiseZone,
  type RideProfile,
} from "@/lib/ride-permits";

import { RIDE_TYPE_ICON, RIDE_TYPE_LABEL } from "./catalog";

const PASSENGER_COUNTS = Array.from({ length: TRICYCLE_MAX_PASSENGERS }, (_, i) => i + 1);

/** Apply for a ride type, or change the application: ownership, and for a tricycle its town and passenger limit. */
export function ApplySheet({
  rideType,
  profile,
  zones,
  hasPermits,
  onClose,
  onApplied,
}: {
  /** null = closed. */
  rideType: RideType | null;
  profile: RideProfile | null;
  zones: readonly FranchiseZone[];
  /** Any upload for this type, so a change sends papers back to review. */
  hasPermits: boolean;
  onClose: () => void;
  onApplied: () => void;
}) {
  // Mounted per opening (keyed by the screen): starts on the current application, or on nothing chosen.
  const [owner, setOwner] = useState<boolean | null>(profile?.isUnitOwner ?? null);
  const [zoneId, setZoneId] = useState<string | null>(
    profile?.franchiseZoneId ?? (zones.length === 1 ? zones[0]!.id : null),
  );
  const [limit, setLimit] = useState<number | null>(profile?.passengerLimit ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!rideType) return null;
  const tricycle = rideType === RideType.Tricycle;
  const vehicle = RIDE_TYPE_LABEL[rideType].toLowerCase();
  const ready = owner != null && (!tricycle || (zoneId != null && limit != null));
  const input: ApplyRideTypeInput | null = ready
    ? { rideType, isUnitOwner: owner, franchiseZoneId: tricycle ? zoneId : null, passengerLimit: tricycle ? limit! : 1 }
    : null;
  const reReview = hasPermits && input != null && applicationChanges(profile, input);

  async function onSave() {
    if (!input) return;
    setBusy(true);
    setError(null);
    const result = await applyRideType(input);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onApplied();
  }

  return (
    <Sheet
      visible
      icon={RIDE_TYPE_ICON[rideType]}
      title={profile ? `${RIDE_TYPE_LABEL[rideType]} rides` : `Apply for ${vehicle} rides`}
      onClose={onClose}
      actions={
        <KitButton
          label={profile ? "Save" : "Apply"}
          onPress={() => void onSave()}
          loading={busy}
          disabled={!ready || busy}
        />
      }
    >
      {error ? <Notice>{error}</Notice> : null}

      <Text style={styles.question}>{`Do you own the ${vehicle}?`}</Text>
      <View style={styles.options}>
        <OptionCard icon="key-outline" title="Yes, it's mine" selected={owner === true} onPress={() => setOwner(true)} />
        <OptionCard
          icon="people-outline"
          title="No, I drive for an operator"
          detail={tricycle ? "You'll add the operator's signed authorisation." : undefined}
          selected={owner === false}
          onPress={() => setOwner(false)}
        />
      </View>

      {tricycle ? (
        <>
          <Text style={styles.question}>Which town franchised your tricycle?</Text>
          <View style={styles.options}>
            {zones.map((z) => (
              <OptionCard
                key={z.id}
                icon="location-outline"
                title={z.name}
                selected={zoneId === z.id}
                onPress={() => setZoneId(z.id)}
              />
            ))}
          </View>

          <Text style={styles.question}>How many passengers can it carry?</Text>
          <View style={styles.chips}>
            {PASSENGER_COUNTS.map((n) => (
              <Chip key={n} label={String(n)} selected={limit === n} onPress={() => setLimit(n)} />
            ))}
          </View>
        </>
      ) : null}

      {reReview ? (
        <View style={styles.notice}>
          <Notice tone="info">Your papers for this ride type will be reviewed again.</Notice>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  question: { ...type.label, color: color.text, marginTop: space.lg, marginBottom: space.sm },
  options: { gap: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  notice: { marginTop: space.lg },
});
