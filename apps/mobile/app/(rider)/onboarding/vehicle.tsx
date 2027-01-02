import {
  KYC_PHOTO_MAX_EDGE_PX,
  KYC_VEHICLE_TEXT_MAX_CHARS,
  KycDocumentReviewStatus,
  formatDriversLicenseNumber,
  OPTIONAL_VEHICLE_FIELDS,
  UNIT_PHOTO_KIND,
  VehicleTier,
  kycDocumentKindHints,
  kycVehicleFieldLabels,
  requiredVehicleFieldsForTier,
  validateRiderVehicle,
  type VehicleDetailErrors,
  type VehicleDetailField,
} from "@norte/shared";
import { useInterruptedCapture, withCapture } from "@/lib/capture-recovery";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import {
  AppScreen,
  BottomBar,
  Card,
  DateField,
  EmptyState,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatusPill,
  TextField,
  color,
  space,
  type IconName,
} from "@/components/kit";
import { onboardingHeader } from "@/features/rider/OnboardingHeader";
import { SideSwitchFooter } from "@/features/shared/SideSwitchRow";
import {
  useOnboardingDraft,
  useOnboardingNav,
} from "@/features/rider/onboarding-flow";
import { useAuth } from "@/lib/auth-context";
import {
  captureKycPhoto,
  fetchKycDocuments,
  uploadKycDocument,
  type RiderKycDocumentRow,
} from "@/lib/kyc-upload";
import { friendlyRiderKycError } from "@/lib/rider-errors";
import {
  fetchOwnRiderProfile,
  type RiderProfileRow,
} from "@/lib/rider-profile";
import {
  fetchRiderVehicleDetails,
  saveRiderVehicleDetails,
  type RiderVehicleDetails,
} from "@/lib/rider-vehicle";

const THIS_YEAR = new Date().getFullYear();
const EMPTY_VALUES: Record<VehicleDetailField, string> = {
  plateNumber: "",
  orNumber: "",
  crNumber: "",
  make: "",
  model: "",
  color: "",
  franchiseNumber: "",
  engineNumber: "",
  chassisNumber: "",
  licenseNumber: "",
  licenseExpiry: "",
};

/** Fields that hold document numbers or codes rather than words. */
const CODE_FIELDS = new Set<VehicleDetailField>([
  "plateNumber",
  "orNumber",
  "crNumber",
  "franchiseNumber",
  "engineNumber",
  "chassisNumber",
  "licenseNumber",
]);

const FIELD_ICON: Partial<Record<VehicleDetailField, IconName>> = {
  plateNumber: "pricetag-outline",
  licenseNumber: "card-outline",
  licenseExpiry: "calendar-outline",
};

/** Sample values, shaped like the real document, so the rider knows what goes where. */
const PLACEHOLDER: Partial<Record<VehicleDetailField, string>> = {
  plateNumber: "e.g. ABC 1234 or 123 ABC",
  orNumber: "e.g. 1234567890",
  crNumber: "e.g. 123456789",
  franchiseNumber: "e.g. TODA-0123",
  engineNumber: "e.g. JFZ1E-1234567",
  chassisNumber: "e.g. MH1JFZ123KK123456",
  licenseNumber: "e.g. N01-23-456789",
};

/** Where each number is printed. */
const HINT: Partial<Record<VehicleDetailField, string>> = {
  plateNumber: "As on your plate or CR. Temporary plates are fine.",
  orNumber: "Top right of your LTO Official Receipt.",
  crNumber: "Top right of your Certificate of Registration.",
  licenseNumber: "Top of your license, next to your name.",
};

export default function RiderVehicleScreen() {
  const { user } = useAuth();
  const draft = useOnboardingDraft();
  const nav = useOnboardingNav();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  // What the rider typed here before leaving the step wins over the saved copy.
  const [values, setValues] = useState<Record<VehicleDetailField, string>>(
    draft.get().vehicle ?? EMPTY_VALUES,
  );
  const [errors, setErrors] = useState<VehicleDetailErrors>({});
  const [error, setError] = useState<string | null>(null);
  // A new object per failed check, so the same field is scrolled to again.
  const [reveal, setReveal] = useState<{ field: VehicleDetailField } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // ADR-021: every tier photographs its unit here; ops reads make, model and
  // color off this photo instead of the rider typing them.
  const [photo, setPhoto] = useState<RiderKycDocumentRow | null>(null);
  const [capturing, setCapturing] = useState(false);
  // A photo that couldn't be sent (no signal), to send again without taking it again.
  const [unsent, setUnsent] = useState<{ uri: string; mimeType: string } | null>(null);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    Promise.all([
      fetchOwnRiderProfile(user.id),
      fetchRiderVehicleDetails(user.id),
      fetchKycDocuments(user.id),
    ])
      .then(([nextProfile, vehicle, docs]) => {
        if (cancelled) return;
        setProfile(nextProfile);
        setPhoto(docs.find((doc) => doc.kind === UNIT_PHOTO_KIND) ?? null);
        if (vehicle && !draft.get().vehicle) {
          setValues({
            plateNumber: vehicle.plateNumber ?? "",
            orNumber: vehicle.orNumber ?? "",
            crNumber: vehicle.crNumber ?? "",
            make: vehicle.make ?? "",
            model: vehicle.model ?? "",
            color: vehicle.color ?? "",
            franchiseNumber: vehicle.franchiseNumber ?? "",
            engineNumber: vehicle.engineNumber ?? "",
            chassisNumber: vehicle.chassisNumber ?? "",
            licenseNumber: vehicle.licenseNumber ?? "",
            licenseExpiry: vehicle.licenseExpiry ?? "",
          });
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          friendlyRiderKycError(err instanceof Error ? err.message : null),
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, draft]);

  const tier = (profile?.vehicleTier ??
    draft.get().tier ??
    VehicleTier.MotoFleet) as VehicleTier;
  const requiredFields = requiredVehicleFieldsForTier(tier);

  function setField(field: VehicleDetailField, value: string) {
    setValues((current) => {
      const next = { ...current, [field]: value };
      draft.patch({ vehicle: next });
      return next;
    });
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  // A rejected photo counts as missing until it is retaken.
  const photoDone =
    photo != null && photo.reviewStatus !== KycDocumentReviewStatus.Rejected;

  async function onCapture() {
    if (!user) {
      setError("You've been signed out. Please sign in again.");
      return;
    }
    if (!profile?.kycConsentAt) {
      setError(
        "Tick the consent box on the Documents step first — we can't store photos without it.",
      );
      return;
    }
    setError(null);
    if (unsent) {
      await savePhoto(unsent);
      return;
    }
    // The license number stays off the phone's storage, like every ID number (`OnboardingDraft`).
    const picked = await withCapture(
      {
        key: "kyc:unit",
        route: "/(rider)/onboarding/vehicle",
        draft: { values: { ...values, licenseNumber: "" } },
        maxEdge: KYC_PHOTO_MAX_EDGE_PX,
      },
      () => captureKycPhoto(UNIT_PHOTO_KIND),
    );
    if (!picked) {
      setError(
        "Camera permission denied or capture cancelled. The unit photo must be taken now, in the app.",
      );
      return;
    }
    await savePhoto(picked);
  }

  async function savePhoto(picked: { uri: string; mimeType: string }) {
    if (!user) return;
    setCapturing(true);
    const result = await uploadKycDocument({
      kind: UNIT_PHOTO_KIND,
      fileUri: picked.uri,
      mimeType: picked.mimeType,
    });
    setUnsent(result.notSent ? picked : null);
    if (result.error) {
      setCapturing(false);
      setError(result.error);
      return;
    }
    try {
      const docs = await fetchKycDocuments(user.id);
      setPhoto(docs.find((doc) => doc.kind === UNIT_PHOTO_KIND) ?? null);
    } catch (err: unknown) {
      setError(
        friendlyRiderKycError(err instanceof Error ? err.message : null),
      );
    }
    setCapturing(false);
  }

  // Android closed the app behind the camera: what was typed and the photo it kept come back.
  useInterruptedCapture(!loading && user ? "kyc:unit" : null, ({ draft: saved, photo: taken }) => {
    const typed = (saved as { values: typeof values }).values;
    const next = { ...typed, licenseNumber: values.licenseNumber };
    setValues(next);
    draft.patch({ vehicle: next });
    if (taken) void savePhoto(taken);
  });

  async function onSave() {
    if (!user) {
      setError("You've been signed out. Please sign in again.");
      return;
    }

    setReveal(null);
    if (!photoDone) {
      setError("Take a photo of your unit to continue.");
      return;
    }
    if (requiredFields.length === 0) {
      nav.goTo("Review");
      return;
    }

    const nextErrors = validateRiderVehicle(tier, values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError("Check the highlighted fields.");
      const first = [...requiredFields, ...OPTIONAL_VEHICLE_FIELDS].find((field) => nextErrors[field]);
      setReveal(first ? { field: first } : null);
      return;
    }

    setError(null);
    setSaving(true);

    const details: RiderVehicleDetails = {
      riderId: user.id,
      plateNumber: values.plateNumber,
      orNumber: values.orNumber,
      crNumber: values.crNumber,
      make: values.make,
      model: values.model,
      color: values.color,
      franchiseNumber: values.franchiseNumber,
      engineNumber: values.engineNumber,
      chassisNumber: values.chassisNumber,
      licenseNumber: values.licenseNumber,
      licenseExpiry: values.licenseExpiry,
    };

    const result = await saveRiderVehicleDetails(details);
    setSaving(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    nav.goTo("Review");
  }

  const header = onboardingHeader({
    step: "Unit",
    title: "Your unit",
    onBack: () => nav.backFrom("Unit", tier),
  });

  if (loading) {
    return (
      <AppScreen {...header}>
        <Card>
          <EmptyState
            icon="car-outline"
            loading
            title="Loading unit details…"
          />
        </Card>
      </AppScreen>
    );
  }

  // Document numbers are codes: all caps, no autocorrect. The expiry date is
  // picked from a list, not typed.
  const renderField = (
    field: VehicleDetailField,
    i: number,
    list: readonly VehicleDetailField[],
  ) => {
    if (field === "licenseExpiry") {
      return (
        <DateField
          key={field}
          label={kycVehicleFieldLabels[field]}
          value={values[field]}
          onChange={(value) => setField(field, value)}
          minYear={THIS_YEAR}
          maxYear={THIS_YEAR + 10}
          defaultYear={THIS_YEAR + 1}
          placeholder="Choose the expiry date"
          hint="As printed on your license."
          error={errors[field]}
          revealOn={reveal?.field === field ? reveal : undefined}
        />
      );
    }
    const isCode = CODE_FIELDS.has(field);
    return (
      <TextField
        key={field}
        label={kycVehicleFieldLabels[field]}
        icon={FIELD_ICON[field]}
        value={values[field]}
        onChangeText={(value) =>
          setField(
            field,
            field === "licenseNumber"
              ? formatDriversLicenseNumber(value)
              : value,
          )
        }
        placeholder={PLACEHOLDER[field] ?? kycVehicleFieldLabels[field]}
        hint={HINT[field]}
        autoCapitalize={isCode ? "characters" : "words"}
        autoCorrect={false}
        spellCheck={false}
        maxLength={KYC_VEHICLE_TEXT_MAX_CHARS}
        error={errors[field]}
        revealOn={reveal?.field === field ? reveal : undefined}
        returnKeyType={i === list.length - 1 ? "done" : "next"}
      />
    );
  };

  return (
    <AppScreen
      {...header}
      scrollToTopOn={reveal ? null : error}
      bottomBar={
        <BottomBar>
          <KitButton
            label={
              photoDone
                ? requiredFields.length > 0
                  ? "Save and continue"
                  : "Continue to review"
                : "Take the unit photo first"
            }
            icon={photoDone ? "arrow-forward" : undefined}
            onPress={() => void onSave()}
            loading={saving}
            disabled={capturing}
          />
        </BottomBar>
      }
    >
      {error ? <Notice>{error}</Notice> : null}

      <Section
        title="Photo of your unit"
        hint="In-app camera only. Ops reads the make, model and color from this photo."
      >
        <Card flush>
          <ListRow
            icon={
              photoDone
                ? "checkmark-circle"
                : tier === VehicleTier.MicroMobility
                  ? "bicycle"
                  : "car-outline"
            }
            iconTone="coral"
            label="Unit photo"
            detail={
              photo?.reviewStatus === KycDocumentReviewStatus.Rejected &&
              photo.reviewNote
                ? photo.reviewNote
                : kycDocumentKindHints[UNIT_PHOTO_KIND]
            }
            danger={photo?.reviewStatus === KycDocumentReviewStatus.Rejected}
            divider={false}
            disabled={capturing}
            onPress={() => void onCapture()}
            right={
              capturing ? (
                <ActivityIndicator color={color.blue} />
              ) : unsent ? (
                <StatusPill tone="coral" icon="cloud-upload-outline" label="Send again" />
              ) : photoDone ? (
                <StatusPill tone="muted" label="Retake" />
              ) : (
                <StatusPill tone="blue" icon="camera" label="Take photo" />
              )
            }
          />
        </Card>
      </Section>

      {requiredFields.length > 0 ? (
        <Section
          title="Required"
          hint="Copy these exactly from your license and OR/CR. Ops compares them with your photos."
        >
          <Card>
            <View style={{ gap: space.lg }}>
              {requiredFields.map(renderField)}
            </View>
          </Card>
        </Section>
      ) : null}

      {requiredFields.length > 0 ? (
        <Section
          title="Optional"
          hint="Add these when they're printed on your documents."
        >
          <Card>
            <View style={{ gap: space.lg }}>
              {OPTIONAL_VEHICLE_FIELDS.map(renderField)}
            </View>
          </Card>
        </Section>
      ) : (
        <Notice tone="info">
          A bicycle or e-bike has no plate, OR/CR or driver&apos;s license, so
          the photo is all ops needs here.
        </Notice>
      )}
      <SideSwitchFooter />
    </AppScreen>
  );
}
