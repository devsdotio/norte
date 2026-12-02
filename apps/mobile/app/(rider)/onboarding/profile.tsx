import {
  GovernmentIdType,
  VehicleTier,
  canEditKyc,
  governmentIdNumberHints,
  governmentIdTypeLabels,
  validateRiderIdentity,
  type RiderIdentityErrors,
  type RiderIdentityInput,
} from "@norte/shared";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Text } from "react-native";

import { Button, Choice, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { fetchRiderIdentity, saveRiderIdentity } from "@/lib/rider-identity";
import { fetchOwnRiderProfile, registerRider } from "@/lib/rider-profile";

const ID_OPTIONS = Object.values(GovernmentIdType).map((value) => ({
  value,
  label: governmentIdTypeLabels[value],
}));

const EMPTY: RiderIdentityInput = {
  firstName: "",
  middleName: "",
  lastName: "",
  birthdate: "",
  governmentIdType: null,
  governmentIdNumber: "",
};

function parseTier(raw: string | string[] | undefined): VehicleTier | null {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return n >= 1 && n <= 4 ? (n as VehicleTier) : null;
}

export default function RiderProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tier?: string }>();
  const { user } = useAuth();
  const chosenTier = parseTier(params.tier);

  const [values, setValues] = useState<RiderIdentityInput>(EMPTY);
  const [errors, setErrors] = useState<RiderIdentityErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    (async () => {
      const [profile, identity] = await Promise.all([
        fetchOwnRiderProfile(user.id),
        fetchRiderIdentity(user.id),
      ]);
      if (cancelled) return;
      if (profile && !canEditKyc(profile.kycStatus)) {
        router.replace("/(rider)/onboarding/review" as Href);
        return;
      }
      if (identity) setValues(identity);
      setLoading(false);
    })().catch((err: unknown) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : "Could not load your details.");
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [user, router]);

  function set<K extends keyof RiderIdentityInput>(field: K, value: RiderIdentityInput[K]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function onSave() {
    const nextErrors = validateRiderIdentity(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setError(null);
    setSaving(true);
    // No tier in the route means the rider came back to edit an existing draft.
    const registered = chosenTier ? await registerRider(chosenTier) : {};
    const result = registered.error ? registered : await saveRiderIdentity(values);
    setSaving(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    router.replace("/(rider)/onboarding/documents");
  }

  if (loading) {
    return (
      <Screen>
        <Title>Your details</Title>
        <Subtitle>Loading…</Subtitle>
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Your details</Title>
      <Subtitle>
        Copy these exactly from your ID. One person can hold one rider account, and these details
        are locked once you submit.
      </Subtitle>

      <Field
        label="First name"
        value={values.firstName}
        onChangeText={(v) => set("firstName", v)}
        autoCapitalize="words"
        autoComplete="given-name"
        error={errors.firstName}
      />
      <Field
        label="Middle name (optional)"
        value={values.middleName ?? ""}
        onChangeText={(v) => set("middleName", v)}
        autoCapitalize="words"
      />
      <Field
        label="Last name"
        value={values.lastName}
        onChangeText={(v) => set("lastName", v)}
        autoCapitalize="words"
        autoComplete="family-name"
        error={errors.lastName}
      />
      <Field
        label="Birthdate"
        value={values.birthdate}
        onChangeText={(v) => set("birthdate", v)}
        placeholder="YYYY-MM-DD"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        error={errors.birthdate}
      />
      <Text style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600", marginTop: 8 }}>
        Your government ID
      </Text>
      <Text style={{ color: "#94A3B8", fontSize: 13, lineHeight: 18, marginTop: 4, marginBottom: 12 }}>
        Pick the one ID you will photograph next. Its number must match the photo — it is how we
        make sure each person has only one rider account.
      </Text>
      <Choice
        label="Which ID? (pick one)"
        options={ID_OPTIONS}
        value={values.governmentIdType}
        onChange={(v) => set("governmentIdType", v)}
        error={errors.governmentIdType}
      />
      <Field
        label={
          values.governmentIdType
            ? governmentIdNumberHints[values.governmentIdType].label
            : "ID number (pick an ID first)"
        }
        placeholder={
          values.governmentIdType
            ? `e.g. ${governmentIdNumberHints[values.governmentIdType].example}`
            : undefined
        }
        editable={values.governmentIdType != null}
        value={values.governmentIdNumber}
        onChangeText={(v) => set("governmentIdNumber", v)}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={60}
        error={errors.governmentIdNumber}
      />
      {values.governmentIdType && !errors.governmentIdNumber ? (
        <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: -6, marginBottom: 12 }}>
          {governmentIdNumberHints[values.governmentIdType].where}
        </Text>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button label="Save and continue" onPress={() => void onSave()} loading={saving} />
    </Screen>
  );
}
