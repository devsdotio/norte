import {
  OPTIONAL_VEHICLE_FIELDS,
  VehicleTier,
  isLicenseExpired,
  kycVehicleFieldLabels,
  requiredVehicleFieldsForTier,
  type VehicleDetailField,
} from "@norte/shared";
import { useRouter, type Href } from "expo-router";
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
import { OnboardingHeader } from "@/features/rider/OnboardingHeader";
import { useAuth } from "@/lib/auth-context";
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

function isClearableDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

export default function RiderVehicleScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [values, setValues] = useState<Record<VehicleDetailField, string>>(EMPTY_VALUES);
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
        if (vehicle) {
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
        setError(err instanceof Error ? err.message : "Could not load unit details.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const tier = (profile?.vehicleTier ?? VehicleTier.MotoFleet) as VehicleTier;
  const requiredFields = requiredVehicleFieldsForTier(tier);

  function setField(field: VehicleDetailField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function onSave() {
    if (!user) {
      setError("Session expired — sign in again.");
      return;
    }

    const expiry = values.licenseExpiry.trim();
    if (requiredFields.includes("licenseExpiry")) {
      if (!isClearableDate(expiry)) {
        setError("Enter the full license expiry date, year first, as printed on the card.");
        return;
      }
      if (isLicenseExpired(expiry)) {
        setError("That driver's license has expired — renew it before applying.");
        return;
      }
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

    router.replace("/(rider)/onboarding/review" as Href);
  }

  const goReview = () => router.replace("/(rider)/onboarding/review" as Href);
  const header = (
    <OnboardingHeader
      step="Unit"
      title="Your unit"
      onBack={router.canGoBack() ? () => router.back() : undefined}
    />
  );

  if (loading) {
    return (
      <AppScreen header={header}>
        <Card>
          <EmptyState icon="car-outline" loading title="Loading unit details…" />
        </Card>
      </AppScreen>
    );
  }

  if (requiredFields.length === 0) {
    return (
      <AppScreen
        header={header}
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
        maxLength={40}
        returnKeyType={i === list.length - 1 ? "done" : "next"}
      />
    );
  };

  return (
    <AppScreen
      header={header}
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
