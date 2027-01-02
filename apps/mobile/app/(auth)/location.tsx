import {
  PLACE_LABELS,
  brandColors,
  graphiteColors,
  lightColors,
  validateLandmark,
  type PlaceLabel,
} from "@norte/shared";
import { Redirect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Keyboard, Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { AuthShell, STEP_COMPLETE_MS, authStepsFor } from "@/components/auth-shell";
import { FadeIn, font, Icon, type IconName } from "@/components/kit";
import { Button, ChoiceChip, ErrorText, Field, FieldLabel, SelectField } from "@/components/ui";
import { BarangayPicker } from "@/features/customer/BarangayPicker";
import { customerZoneAt, saveCustomerAddress } from "@/lib/customer-address";
import { nextAfterSignUp } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { useCustomerPlace } from "@/lib/customer-place-context";
import { haptics } from "@/lib/haptics";
import { readRiderGps } from "@/lib/rider-location";
import { useSide } from "@/lib/side-context";
import { useSignUpBack } from "@/lib/use-sign-up-back";

const LABELS: Record<PlaceLabel, { text: string; icon: IconName }> = {
  home: { text: "Home", icon: "home-outline" },
  work: { text: "Work", icon: "briefcase-outline" },
  other: { text: "Other", icon: "bookmark-outline" },
};

type Pin =
  | { state: "none" }
  | { state: "reading" }
  | { state: "set"; coords: { lng: number; lat: number } }
  | { state: "outside" }
  | { state: "failed"; message: string }
  /** Location permission was refused: the fix is in Settings, not a retry. */
  | { state: "denied" };

/**
 * Customer place (ADR-023). Sign-up step 4 by default; `?edit=1` opens it from
 * Home to change the saved place (no tracker, no skip, Cancel goes back).
 */
export default function LocationScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ edit?: string }>();
  const editing = params.edit === "1";
  const { place, setPlace, skip } = useCustomerPlace();
  const { user } = useAuth();
  const { side } = useSide();
  useSignUpBack(!editing);

  const initial = editing ? place : null;
  const [barangay, setBarangay] = useState<string | null>(initial?.barangay ?? null);
  const [landmark, setLandmark] = useState(initial?.landmark ?? "");
  const [label, setLabel] = useState<PlaceLabel>(initial?.label ?? "home");
  const [pin, setPin] = useState<Pin>({ state: "none" });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Only a real save completes the Location step; skipping leaves it unfinished.
  const [completing, setCompleting] = useState(false);

  // The saved place belongs to the ordering side; on the rider side, the entry decides.
  if (side === "rider") return <Redirect href="/" />;

  async function leave() {
    if (editing) {
      if (router.canGoBack()) router.back();
      else router.replace("/(customer)/(tabs)");
      return;
    }
    // End of sign-up: offer the app lock once (F1.12), then Home.
    router.replace((await nextAfterSignUp(user?.id)) as Href);
  }

  /** Denied earlier: it may be allowed by now, so try first and open Settings only when it is still refused. */
  async function onDeniedTap() {
    if (await onUseLocation()) await Linking.openSettings();
  }

  /** Resolves true when Norte isn't allowed to see the location. */
  async function onUseLocation(): Promise<boolean> {
    setPin({ state: "reading" });
    const gps = await readRiderGps();
    if (!gps.coords) {
      haptics.warning();
      setPin(
        gps.denied
          ? { state: "denied" }
          : {
              state: "failed",
              message: "We couldn't find you just now. Your barangay and landmark are enough.",
            },
      );
      return gps.denied === true;
    }
    const coords = { lng: gps.coords.lng, lat: gps.coords.lat };
    const zone = await customerZoneAt(coords);
    if (zone.error) {
      haptics.warning();
      setPin({
        state: "failed",
        message: "We couldn't check that spot. You can save without a pin.",
      });
      return false;
    }
    if (zone.zoneSlug) haptics.success();
    else haptics.warning();
    setPin(zone.zoneSlug ? { state: "set", coords } : { state: "outside" });
    return false;
  }

  async function onSave() {
    if (completing || saving) return;
    if (!barangay) {
      setError("Choose your barangay.");
      return;
    }
    const checked = validateLandmark(landmark);
    if (!checked.landmark) {
      setError(checked.error ?? "Add a landmark.");
      return;
    }
    setError(null);
    setSaving(true);
    const result = await saveCustomerAddress({
      barangay,
      landmark: checked.landmark,
      label,
      coords: pin.state === "set" ? pin.coords : undefined,
    });
    setSaving(false);
    if (result.error || !result.address) {
      haptics.error();
      setError(result.error ?? "Couldn't save your place. Try again.");
      return;
    }
    haptics.success();
    Keyboard.dismiss();
    if (!editing) {
      setCompleting(true);
      await new Promise((resolve) => setTimeout(resolve, STEP_COMPLETE_MS));
    }
    setPlace(result.address);
    await leave();
  }

  async function onSkip() {
    Keyboard.dismiss();
    await skip();
    await leave();
  }

  const cleanLandmark = landmark.replace(/\s+/g, " ").trim();
  const ready = !!barangay && cleanLandmark.length >= 5;
  const losesOldPin = editing && !!place?.hasPin && pin.state !== "set";

  return (
    <AuthShell
      form
      completing={completing}
      // Barangay is half, a usable landmark the other half; the pin is optional.
      progress={(barangay ? 0.5 : 0) + Math.min(cleanLandmark.length / 5, 1) * 0.5}
      compact
      heroArt="place"
      heroBack={editing ? { label: "Home", onPress: () => void leave() } : undefined}
      tag={editing ? "Riders use this for every errand." : "Shop and Delivery in Bogo City."}
      headline={editing && place ? "Change your\nplace" : "Where do\nwe deliver?"}
      steps={editing ? undefined : authStepsFor("customer")}
      step={3}
      title="Your place"
      subtitle="Tell riders how to find you the way you'd tell a neighbour: your barangay and a landmark."
      footer={
        <>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button
            label={editing ? "Save changes" : "Save place"}
            icon={editing ? "checkmark" : "arrow-forward"}
            onPress={() => void onSave()}
            loading={saving}
            disabled={!ready}
          />
          {editing ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityHint="You'll add a drop-off on your first errand instead."
              onPress={() => void onSkip()}
              hitSlop={8}
              style={styles.skip}
            >
              <Text style={styles.skipText}>Skip for now</Text>
            </Pressable>
          )}
        </>
      }
    >
      <FieldLabel>Barangay</FieldLabel>
      <SelectField
        icon="map-outline"
        value={barangay}
        placeholder="Choose your barangay"
        accessibilityLabel="Barangay"
        onPress={() => setPickerOpen(true)}
      />

      <FieldLabel hint="Something a rider can spot from the road.">Landmark</FieldLabel>
      <Field
        icon="flag-outline"
        value={landmark}
        onChangeText={(v) => {
          setLandmark(v);
          if (error) setError(null);
        }}
        placeholder="e.g. Blue gate beside the chapel, 2nd house"
        accessibilityLabel="Landmark"
        autoCapitalize="sentences"
        multiline
        maxLength={200}
        style={styles.landmark}
      />

      <FieldLabel>Save as</FieldLabel>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {PLACE_LABELS.map((l) => (
          <ChoiceChip
            key={l}
            icon={LABELS[l].icon}
            label={LABELS[l].text}
            selected={label === l}
            onPress={() => setLabel(l)}
          />
        ))}
      </View>

      <PinCard
        pin={pin}
        losesOldPin={losesOldPin}
        onPress={() =>
          pin.state === "denied" ? void onDeniedTap() : void onUseLocation()
        }
      />

      {ready ? (
        <FadeIn distance={10}>
          <RiderPreview
            landmark={cleanLandmark}
            barangay={barangay}
            label={LABELS[label]}
            pinned={pin.state === "set"}
          />
        </FadeIn>
      ) : null}

      <BarangayPicker
        visible={pickerOpen}
        selected={barangay}
        onSelect={(name) => {
          setBarangay(name);
          setPickerOpen(false);
          if (error) setError(null);
        }}
        onClose={() => setPickerOpen(false)}
      />
    </AuthShell>
  );
}

/** The optional GPS pin as one tappable row: state icon, what happened, what to do. */
function PinCard({
  pin,
  losesOldPin,
  onPress,
}: {
  pin: Pin;
  losesOldPin: boolean;
  onPress: () => void;
}) {
  const view: {
    icon: IconName;
    tone: "idle" | "ok" | "warn";
    title: string;
    note: string;
    action?: string;
  } =
    pin.state === "set"
      ? {
          icon: "checkmark-circle",
          tone: "ok",
          title: "Pin added",
          note: "We'll keep it with your place.",
          action: "Update",
        }
      : pin.state === "outside"
        ? {
            icon: "navigate-circle-outline",
            tone: "warn",
            title: "You're outside Bogo City",
            note: "We won't pin this spot. Your barangay and landmark still work.",
            action: "Try again",
          }
        : pin.state === "failed"
          ? {
              icon: "alert-circle-outline",
              tone: "warn",
              title: "No pin",
              note: pin.message,
              action: "Try again",
            }
          : pin.state === "denied"
            ? {
                icon: "settings-outline",
                tone: "warn",
                title: "Location is off for Norte",
                note: "Turn it on in Settings to add a pin. Your barangay and landmark are enough without it.",
                action: "Settings",
              }
            : {
                icon: "locate",
                tone: "idle",
                title: pin.state === "reading" ? "Finding you…" : "Pin my current location",
                note: losesOldPin
                  ? "Optional. Saving without a new pin removes your old one."
                  : "Optional. Use it if you're at this place now.",
              };

  const iconColor =
    view.tone === "ok"
      ? brandColors.graphiteNavy
      : view.tone === "warn"
        ? brandColors.sunsetCoral
        : brandColors.white;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${view.title}. ${view.note}`}
      accessibilityState={{ busy: pin.state === "reading" }}
      disabled={pin.state === "reading"}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pinCard,
        view.tone === "ok" && styles.pinCardOk,
        pressed && styles.pinCardPressed,
      ]}
    >
      <FadeIn key={pin.state} distance={4} style={styles.pinContent}>
        <View
          style={[
            styles.pinDisc,
            view.tone === "ok" && styles.pinDiscOk,
            view.tone === "warn" && styles.pinDiscWarn,
          ]}
        >
          {pin.state === "reading" ? (
            <ActivityIndicator color={brandColors.white} />
          ) : (
            <Icon name={view.icon} size={22} color={iconColor} />
          )}
        </View>
        <View style={styles.pinText}>
          <Text style={styles.pinTitle}>{view.title}</Text>
          <Text accessibilityLiveRegion="polite" style={styles.pinNote}>
            {view.note}
          </Text>
        </View>
        {view.action ? <Text style={styles.pinAction}>{view.action}</Text> : null}
      </FadeIn>
    </Pressable>
  );
}

/** The one bright surface on the sheet: the place as the rider's job card shows it. */
function RiderPreview({
  landmark,
  barangay,
  label,
  pinned,
}: {
  landmark: string;
  barangay: string;
  label: { text: string; icon: IconName };
  pinned: boolean;
}) {
  return (
    <View
      style={styles.preview}
      accessible
      accessibilityLabel={`Your rider will see: ${landmark}, Barangay ${barangay}, Bogo City${pinned ? ", with a GPS pin" : ""}`}
    >
      <View style={styles.previewHead}>
        <Icon name="bicycle" size={16} color={lightColors.textMuted} />
        <Text style={styles.previewLabel}>Your rider will see</Text>
      </View>
      <View style={styles.previewBody}>
        <View style={styles.previewPinDisc}>
          <Icon name="location" size={22} color={brandColors.white} />
        </View>
        <View style={styles.previewText}>
          <Text style={styles.previewLandmark}>{landmark}</Text>
          <Text style={styles.previewArea}>{`Brgy. ${barangay}, Bogo City`}</Text>
        </View>
      </View>
      <View style={styles.previewTags}>
        <View style={styles.previewTag}>
          <Icon name={label.icon} size={14} color={brandColors.graphiteNavy} />
          <Text style={styles.previewTagText}>{label.text}</Text>
        </View>
        {pinned ? (
          <View style={[styles.previewTag, styles.previewTagBlue]}>
            <Icon name="navigate" size={14} color={brandColors.electricBlue} />
            <Text style={styles.previewTagText}>GPS pin</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  landmark: {
    minHeight: 96,
    textAlignVertical: "top",
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 20,
  },
  pinCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 72,
    padding: 14,
    marginBottom: 20,
    borderRadius: 22,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: graphiteColors.border,
    backgroundColor: graphiteColors.raised,
  },
  pinContent: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  pinCardOk: {
    borderStyle: "solid",
    borderColor: brandColors.sunsetCoral,
  },
  pinCardPressed: {
    borderColor: graphiteColors.textMuted,
  },
  pinDisc: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brandColors.electricBlue,
  },
  pinDiscOk: {
    backgroundColor: brandColors.sunsetCoral,
  },
  pinDiscWarn: {
    backgroundColor: brandColors.graphiteNavy,
    borderWidth: 1,
    borderColor: graphiteColors.border,
  },
  pinText: {
    flex: 1,
  },
  pinTitle: {
    fontFamily: font.semibold,
    fontSize: 16,
    lineHeight: 22,
    color: brandColors.white,
  },
  pinNote: {
    marginTop: 2,
    fontFamily: font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: graphiteColors.textMuted,
  },
  pinAction: {
    fontFamily: font.semibold,
    fontSize: 15,
    color: brandColors.sunsetCoral,
  },
  preview: {
    marginBottom: 20,
    padding: 18,
    borderRadius: 24,
    backgroundColor: brandColors.white,
  },
  previewHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  previewLabel: {
    fontSize: 14,
    fontFamily: font.semibold,
    color: lightColors.textMuted,
  },
  previewBody: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  previewPinDisc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brandColors.sunsetCoral,
  },
  previewText: {
    flex: 1,
  },
  previewLandmark: {
    fontSize: 20,
    lineHeight: 26,
    fontFamily: font.bold,
    letterSpacing: -0.3,
    color: brandColors.graphiteNavy,
  },
  previewArea: {
    marginTop: 4,
    fontFamily: font.regular,
    fontSize: 15,
    lineHeight: 21,
    color: lightColors.textMuted,
  },
  previewTags: {
    marginTop: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  previewTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: lightColors.muted,
  },
  previewTagBlue: {
    backgroundColor: brandColors.lavenderMist,
  },
  previewTagText: {
    fontFamily: font.semibold,
    fontSize: 13,
    color: brandColors.graphiteNavy,
  },
  skip: {
    alignSelf: "center",
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  skipText: {
    fontSize: 15,
    fontFamily: font.semibold,
    color: brandColors.sunsetCoral,
  },
});
