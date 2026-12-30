import {
  GOVERNMENT_ID_NUMBER_MAX_CHARS,
  GovernmentIdType,
  VehicleTier,
  canEditKyc,
  formatGovernmentIdNumber,
  governmentIdNumberFormats,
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
import { onboardingHeader } from "@/features/rider/OnboardingHeader";
import { SideSwitchFooter } from "@/features/shared/SideSwitchRow";
import {
  useOnboardingDraft,
  useOnboardingNav,
} from "@/features/rider/onboarding-flow";
import { TIER } from "@/features/shared/tiers";
import { useAuth } from "@/lib/auth-context";
import { friendlyRiderKycError } from "@/lib/rider-errors";
import { PHASE1_BOGO } from "@norte/shared";
import { fetchRiderIdentity, saveRiderIdentity } from "@/lib/rider-identity";
import { useRiderEntryRetry } from "@/lib/rider-entry";
import { fetchOwnRiderProfile, registerRider } from "@/lib/rider-profile";

const THIS_YEAR = new Date().getFullYear();

const ID_OPTIONS = Object.values(GovernmentIdType).map((value) => ({
  value,
  label: governmentIdTypeLabels[value],
}));

/** Top to bottom on the screen: the first one with an error is scrolled to. The ID type sits right above its number. */
const FIELD_ORDER = ["firstName", "middleName", "lastName", "birthdate", "governmentIdType", "governmentIdNumber"] as const;
type RevealField = Exclude<(typeof FIELD_ORDER)[number], "governmentIdType">;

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
  const draft = useOnboardingDraft();
  const nav = useOnboardingNav();
  const retryRiderEntry = useRiderEntryRetry();
  // What the rider typed here before leaving the step wins over the saved copy.
  const typed = draft.get().identity;

  const [values, setValues] = useState<RiderIdentityInput>(typed ?? EMPTY);
  const [errors, setErrors] = useState<RiderIdentityErrors>({});
  const [error, setError] = useState<string | null>(null);
  // A new object per failed check, so the same field is scrolled to again.
  const [reveal, setReveal] = useState<{ field: RevealField } | null>(null);
  const [tier, setTier] = useState<VehicleTier | null>(
    chosenTier ?? draft.get().tier ?? null,
  );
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
      if (identity && !draft.get().identity) setValues(identity);
      if (!chosenTier && !draft.get().tier && profile)
        setTier(profile.vehicleTier);
      setLoading(false);
    })().catch((err: unknown) => {
      if (cancelled) return;
      setError(
        friendlyRiderKycError(err instanceof Error ? err.message : null),
      );
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [user, router, chosenTier, draft]);

  function set<K extends keyof RiderIdentityInput>(
    field: K,
    value: RiderIdentityInput[K],
  ) {
    setValues((current) => {
      const next = { ...current, [field]: value };
      draft.patch({ identity: next });
      return next;
    });
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  /** A new ID type re-formats what was typed, so the number keeps that card's shape. */
  function chooseIdType(next: GovernmentIdType) {
    setValues((current) => {
      const updated = {
        ...current,
        governmentIdType: next,
        governmentIdNumber: formatGovernmentIdNumber(
          next,
          current.governmentIdNumber,
        ),
      };
      draft.patch({ identity: updated });
      return updated;
    });
    setErrors((current) => ({
      ...current,
      governmentIdType: undefined,
      governmentIdNumber: undefined,
    }));
  }

  async function onSave() {
    const nextErrors = validateRiderIdentity(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError("Check the highlighted fields.");
      const first = FIELD_ORDER.find((field) => nextErrors[field]);
      setReveal(first ? { field: first === "governmentIdType" ? "governmentIdNumber" : first } : null);
      return;
    }

    setError(null);
    setReveal(null);
    setSaving(true);
    // No tier in the route means the rider came back to edit an existing draft.
    const registered = chosenTier ? await registerRider(chosenTier) : {};
    const result = registered.error
      ? registered
      : await saveRiderIdentity(values);
    setSaving(false);
    // The rider row now exists (F1.13): read the standing again, once this step's save is known, so "Become a
    // rider" becomes a remembered rider side and the resolved step isn't the one just finished.
    if (chosenTier && !registered.error) retryRiderEntry();

    if (result.error) {
      setError(result.error);
      return;
    }
    nav.goTo("Documents");
  }

  const header = onboardingHeader({
    step: "Profile",
    title: "Your details",
    onBack: () => nav.backFrom("Profile", tier),
  });

  if (loading) {
    return (
      <AppScreen {...header}>
        <ActivityIndicator
          color={color.text}
          style={{ marginTop: space.xxl }}
        />
      </AppScreen>
    );
  }

  const idType = values.governmentIdType;
  const idHint = idType ? governmentIdNumberHints[idType] : null;
  const idDigitsOnly = idType
    ? governmentIdNumberFormats[idType].digitsOnly
    : false;
  const tierInfo = tier ? TIER[tier] : null;
  const revealOn = (field: RevealField) => (reveal?.field === field ? reveal : undefined);

  return (
    <AppScreen
      {...header}
      scrollToTopOn={reveal ? null : error}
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
              placeholder="e.g. Juan"
              value={values.firstName}
              onChangeText={(v) => set("firstName", v)}
              autoCapitalize="words"
              autoComplete="given-name"
              textContentType="givenName"
              error={errors.firstName}
              revealOn={revealOn("firstName")}
            />
            <TextField
              label="Middle name (optional)"
              placeholder="e.g. Santos"
              hint="Leave blank if your ID has none."
              value={values.middleName ?? ""}
              onChangeText={(v) => set("middleName", v)}
              autoCapitalize="words"
              textContentType="middleName"
              error={errors.middleName}
              revealOn={revealOn("middleName")}
            />
            <TextField
              label="Last name"
              placeholder="e.g. Dela Cruz"
              value={values.lastName}
              onChangeText={(v) => set("lastName", v)}
              autoCapitalize="words"
              autoComplete="family-name"
              textContentType="familyName"
              error={errors.lastName}
              revealOn={revealOn("lastName")}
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
              revealOn={revealOn("birthdate")}
            />
          </View>
        </Card>
      </Section>

      <Section
        title="Government ID"
        hint="Pick the one ID you'll photograph next. Its number must match the photo — that's how we keep one account per person."
      >
        <View
          accessibilityRole="radiogroup"
          style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}
        >
          {ID_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              icon="card-outline"
              label={option.label}
              selected={values.governmentIdType === option.value}
              onPress={() => chooseIdType(option.value)}
            />
          ))}
        </View>
        {errors.governmentIdType ? (
          <Notice>{errors.governmentIdType}</Notice>
        ) : null}
        <View style={{ marginTop: space.lg }}>
          <TextField
            label={idHint ? idHint.label : "ID number"}
            icon="keypad-outline"
            placeholder={
              idHint ? `e.g. ${idHint.example}` : "Choose an ID above"
            }
            editable={idType != null}
            value={values.governmentIdNumber}
            onChangeText={(v) =>
              set(
                "governmentIdNumber",
                idType ? formatGovernmentIdNumber(idType, v) : v,
              )
            }
            autoCapitalize="characters"
            autoCorrect={false}
            spellCheck={false}
            keyboardType={idDigitsOnly ? "number-pad" : "default"}
            // The formatter trims to the card's length; a tight maxLength here
            // would count stripped characters (a typed "No.") on web.
            maxLength={GOVERNMENT_ID_NUMBER_MAX_CHARS}
            error={errors.governmentIdNumber}
            revealOn={revealOn("governmentIdNumber")}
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
              onPress={() => nav.backFrom("Profile", tier)}
            />
          </Card>
        </Section>
      ) : null}
      <SideSwitchFooter />
    </AppScreen>
  );
}
