import {
  KYC_VEHICLE_TEXT_MAX_CHARS,
  OPTIONAL_VEHICLE_FIELDS,
  VehicleTier,
  kycVehicleFieldLabels,
  requiredVehicleFieldsForTier,
  validateRiderVehicle,
  type VehicleDetailErrors,
  type VehicleDetailField,
} from "@norte/shared";
import { useEffect, useState } from "react";
import { View } from "react-native";

import {
  AppScreen,
  BottomBar,
  Card,
  DateField,
  EmptyState,
  KitButton,
  Notice,
  Section,
  TextField,
  space,
  type IconName,
} from "@/components/kit";
import { onboardingHeader } from "@/features/rider/OnboardingHeader";
import { useOnboardingDraft, useOnboardingNav } from "@/features/rider/onboarding-flow";
import { useAuth } from "@/lib/auth-context";
import { friendlyRiderKycError } from "@/lib/rider-errors";
import { fetchOwnRiderProfile, type RiderProfileRow } from "@/lib/rider-profile";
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
  color: "color-palette-outline",
};

const PLACEHOLDER: Partial<Record<VehicleDetailField, string>> = {
  licenseExpiry: "YYYY-MM-DD",
  plateNumber: "ABC 1234",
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    Promise.all([fetchOwnRiderProfile(user.id), fetchRiderVehicleDetails(user.id)])
      .then(([nextProfile, vehicle]) => {
        if (cancelled) return;
        setProfile(nextProfile);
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
        setError(friendlyRiderKycError(err instanceof Error ? err.message : null));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, draft]);

  const tier = (profile?.vehicleTier ?? draft.get().tier ?? VehicleTier.MotoFleet) as VehicleTier;
  const requiredFields = requiredVehicleFieldsForTier(tier);

  function setField(field: VehicleDetailField, value: string) {
    setValues((current) => {
      const next = { ...current, [field]: value };
      draft.patch({ vehicle: next });
      return next;
    });
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function onSave() {
    if (!user) {
      setError("Session expired — sign in again.");
      return;
    }

    const nextErrors = validateRiderVehicle(tier, values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError("Check the highlighted fields.");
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

  const goReview = () => nav.goTo("Review");
  const header = onboardingHeader({
    step: "Unit",
    title: "Your unit",
    onBack: () => nav.backFrom("Unit", tier),
  });

  if (loading) {
    return (
      <AppScreen {...header}>
        <Card>
          <EmptyState icon="car-outline" loading title="Loading unit details…" />
        </Card>
      </AppScreen>
    );
  }

  if (requiredFields.length === 0) {
    return (
      <AppScreen
        {...header}
        bottomBar={
          <BottomBar>
            <KitButton label="Continue" icon="arrow-forward" onPress={goReview} />
          </BottomBar>
        }
      >
        {error ? <Notice>{error}</Notice> : null}
        <Card>
          <EmptyState
            icon="bicycle"
            title="Nothing to add for Tier 1"
            body="A bicycle or e-bike has no plate, OR/CR or driver's license. Your personal details, government ID and selfie are all ops needs."
          />
        </Card>
      </AppScreen>
    );
  }

  // Document numbers are codes: all caps, no autocorrect. The expiry date is
  // picked from a list, not typed.
  const renderField = (field: VehicleDetailField, i: number, list: readonly VehicleDetailField[]) => {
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
        onChangeText={(value) => setField(field, value)}
        placeholder={PLACEHOLDER[field] ?? kycVehicleFieldLabels[field]}
        autoCapitalize={isCode ? "characters" : "words"}
        autoCorrect={false}
        spellCheck={false}
        maxLength={KYC_VEHICLE_TEXT_MAX_CHARS}
        error={errors[field]}
        returnKeyType={i === list.length - 1 ? "done" : "next"}
      />
    );
  };

  return (
    <AppScreen
      {...header}
      bottomBar={
        <BottomBar>
          <KitButton
            label="Save and continue"
            icon="arrow-forward"
            onPress={() => void onSave()}
            loading={saving}
          />
        </BottomBar>
      }
    >
      {error ? <Notice>{error}</Notice> : null}

      <Section
        title="Required"
        hint="Copy these exactly from your license and OR/CR. Ops compares them with your photos."
      >
        <Card>
          <View style={{ gap: space.lg }}>{requiredFields.map(renderField)}</View>
        </Card>
      </Section>

      <Section title="Optional" hint="Add these when they're printed on your documents.">
        <Card>
          <View style={{ gap: space.lg }}>{OPTIONAL_VEHICLE_FIELDS.map(renderField)}</View>
        </Card>
      </Section>
    </AppScreen>
  );
}
