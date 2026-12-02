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
import { ActivityIndicator, View } from "react-native";

import {
  AppScreen,
  BottomBar,
  Card,
  Chip,
  DateField,
  KitButton,
  ListRow,
  Notice,
  Section,
  TextField,
  color,
  space,
} from "@/components/kit";
import { OnboardingHeader } from "@/features/rider/OnboardingHeader";
import { TIER } from "@/features/shared/tiers";
import { useAuth } from "@/lib/auth-context";
import { PHASE1_BOGO } from "@norte/shared";
import { fetchRiderIdentity, saveRiderIdentity } from "@/lib/rider-identity";
import { fetchOwnRiderProfile, registerRider } from "@/lib/rider-profile";

const THIS_YEAR = new Date().getFullYear();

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

/**
 * Rider registration step 2 (F1.8 / ADR-022): legal name, birthdate and one
 * government ID. Registers the draft with the tier chosen on the previous
 * step, then saves the identity; both lock once the rider submits.
 */
export default function RiderProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tier?: string }>();
  const { user } = useAuth();
  const chosenTier = parseTier(params.tier);

  const [values, setValues] = useState<RiderIdentityInput>(EMPTY);
  const [errors, setErrors] = useState<RiderIdentityErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [tier, setTier] = useState<VehicleTier | null>(chosenTier);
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
      if (!chosenTier && profile) setTier(profile.vehicleTier);
      setLoading(false);
    })().catch((err: unknown) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : "Could not load your details.");
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [user, router, chosenTier]);

  function set<K extends keyof RiderIdentityInput>(field: K, value: RiderIdentityInput[K]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function onSave() {
    const nextErrors = validateRiderIdentity(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError("Check the highlighted fields.");
      return;
    }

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

  const header = (
    <OnboardingHeader
      step="Profile"
      title="Your details"
      onBack={router.canGoBack() ? () => router.back() : undefined}
    />
  );

  if (loading) {
    return (
      <AppScreen header={header}>
        <ActivityIndicator color={color.text} style={{ marginTop: space.xxl }} />
      </AppScreen>
    );
  }

  const idHint = values.governmentIdType ? governmentIdNumberHints[values.governmentIdType] : null;
  const tierInfo = tier ? TIER[tier] : null;

  return (
    <AppScreen
      header={header}
      bottomBar={
        <BottomBar>
          <KitButton
            label="Continue to documents"
            icon="arrow-forward"
            onPress={() => void onSave()}
            loading={saving}
          />
        </BottomBar>
      }
    >
      {error ? <Notice>{error}</Notice> : null}

      <Section
        title="Name and birthdate"
        hint="Copy these exactly from your ID. One person can hold one rider account, and these lock once you submit."
      >
        <Card>
          <View style={{ gap: space.lg }}>
            <TextField
              label="First name"
              icon="person-outline"
              value={values.firstName}
              onChangeText={(v) => set("firstName", v)}
              autoCapitalize="words"
              autoComplete="given-name"
              textContentType="givenName"
              error={errors.firstName}
            />
            <TextField
              label="Middle name (optional)"
              value={values.middleName ?? ""}
              onChangeText={(v) => set("middleName", v)}
              autoCapitalize="words"
              textContentType="middleName"
            />
            <TextField
              label="Last name"
              value={values.lastName}
              onChangeText={(v) => set("lastName", v)}
              autoCapitalize="words"
              autoComplete="family-name"
              textContentType="familyName"
              error={errors.lastName}
            />
            <DateField
              label="Birthdate"
              value={values.birthdate}
              onChange={(v) => set("birthdate", v)}
              minYear={THIS_YEAR - 100}
              maxYear={THIS_YEAR - PHASE1_BOGO.riderMinAgeYears}
              defaultYear={THIS_YEAR - 25}
              placeholder="Choose your birthday"
              hint={`As on your ID. Riders must be ${PHASE1_BOGO.riderMinAgeYears} or older.`}
              error={errors.birthdate}
            />
          </View>
        </Card>
      </Section>

      <Section
        title="Government ID"
        hint="Pick the one ID you'll photograph next. Its number must match the photo — that's how we keep one account per person."
      >
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {ID_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              icon="card-outline"
              label={option.label}
              selected={values.governmentIdType === option.value}
              onPress={() => set("governmentIdType", option.value)}
            />
          ))}
        </View>
        {errors.governmentIdType ? <Notice>{errors.governmentIdType}</Notice> : null}
        <View style={{ marginTop: space.lg }}>
          <TextField
            label={idHint ? idHint.label : "ID number (pick an ID first)"}
            icon="keypad-outline"
            placeholder={idHint ? `e.g. ${idHint.example}` : undefined}
            editable={values.governmentIdType != null}
            value={values.governmentIdNumber}
            onChangeText={(v) => set("governmentIdNumber", v)}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={60}
            error={errors.governmentIdNumber}
            hint={idHint?.where}
          />
        </View>
      </Section>

      {tierInfo && tier ? (
        <Section title="Vehicle">
          <Card flush>
            <ListRow
              icon={tierInfo.icon}
              iconTone="coral"
              label={`Tier ${tier} · ${tierInfo.label}`}
              detail="Change it on the previous step"
              divider={false}
              onPress={router.canGoBack() ? () => router.back() : undefined}
            />
          </Card>
        </Section>
      ) : null}
    </AppScreen>
  );
}
