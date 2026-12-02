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
import { Text } from "react-native";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { fetchOwnRiderProfile, type RiderProfileRow } from "@/lib/rider-profile";
import {
  fetchRiderVehicleDetails,
  saveRiderVehicleDetails,
  type RiderVehicleDetails,
} from "@/lib/rider-vehicle";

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
  const fields = [...requiredFields, ...OPTIONAL_VEHICLE_FIELDS];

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
        setError("License expiry must be YYYY-MM-DD (as printed on the card).");
        return;
      }
      if (isLicenseExpired(expiry)) {
        setError("That driver's license is already expired — renew it before applying.");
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

  if (loading) {
    return (
      <Screen>
        <Title>Your unit</Title>
        <Subtitle>Loading unit details…</Subtitle>
      </Screen>
    );
  }

  if (requiredFields.length === 0) {
    return (
      <Screen>
        <Title>Your unit</Title>
        <Subtitle>
          Tier 1 is a bicycle or e-bike, so there is no plate, OR/CR or driver&apos;s license to
          record. Your personal details, government ID and selfie are all ops needs.
        </Subtitle>

        {error ? <ErrorText>{error}</ErrorText> : null}

        <Button
          label="Continue"
          onPress={() => router.replace("/(rider)/onboarding/review" as Href)}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Your unit</Title>
      <Subtitle>
        Copy these exactly from your license and OR/CR. Ops compares them with the photos, and
        customers see your plate and unit when you accept a job.
      </Subtitle>

      {fields.map((field) => (
        <Field
          key={field}
          value={values[field]}
          onChangeText={(value) => setField(field, value)}
          label={kycVehicleFieldLabels[field]}
          autoCapitalize={field === "plateNumber" || field === "licenseNumber" ? "characters" : "words"}
          keyboardType={field === "licenseExpiry" ? "numbers-and-punctuation" : "default"}
        />
      ))}

      <Text style={{ color: "#64748B", fontSize: 12, marginBottom: 8 }}>
        Franchise, engine and chassis numbers are optional — add them when they are printed on
        your documents.
      </Text>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button label="Save and continue" onPress={() => void onSave()} loading={saving} />
    </Screen>
  );
}
