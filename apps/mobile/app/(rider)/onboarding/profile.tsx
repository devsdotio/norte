import { VehicleTier } from "@norte/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";

import {
  AppScreen,
  BottomBar,
  Card,
  KitButton,
  ListRow,
  Notice,
  Section,
  TextField,
} from "@/components/kit";
import { OnboardingHeader } from "@/features/rider/OnboardingHeader";
import { TIER } from "@/features/shared/tiers";
import { useAuth } from "@/lib/auth-context";
import { createRiderProfile } from "@/lib/rider-profile";

function parseTier(raw: string | string[] | undefined): VehicleTier {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(value);
  if (n >= 1 && n <= 4) return n as VehicleTier;
  return VehicleTier.MotoFleet;
}

export default function RiderProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tier?: string }>();
  const { user } = useAuth();
  const tier = useMemo(() => parseTier(params.tier), [params.tier]);

  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit() {
    if (!user) {
      setError("Session expired — sign in again.");
      return;
    }
    const name = displayName.trim();
    if (name.length < 2) {
      setError("Enter your full name as it appears on your ID.");
      return;
    }

    setError(null);
    setLoading(true);
    const result = await createRiderProfile({
      userId: user.id,
      displayName: name,
      vehicleTier: tier,
    });
    setLoading(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    router.replace("/(rider)/onboarding/documents");
  }

  const tierInfo = TIER[tier];

  return (
    <AppScreen
      header={
        <OnboardingHeader
          step="Profile"
          title="Your name"
          onBack={router.canGoBack() ? () => router.back() : undefined}
        />
      }
      bottomBar={
        <BottomBar>
          <KitButton
            label="Continue to documents"
            icon="arrow-forward"
            onPress={() => void onSubmit()}
            loading={loading}
            disabled={displayName.trim().length < 2}
          />
        </BottomBar>
      }
    >
      {error ? <Notice>{error}</Notice> : null}

      <Section title="Full name" hint="Ops matches this to your government ID.">
        <TextField
          icon="person-outline"
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="e.g. Juan Dela Cruz"
          accessibilityLabel="Full name"
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
          returnKeyType="done"
          onSubmitEditing={() => void onSubmit()}
        />
      </Section>

      <Section title="Vehicle">
        <Card flush>
          <ListRow
            icon={tierInfo?.icon ?? "bicycle"}
            iconTone="coral"
            label={`Tier ${tier} · ${tierInfo?.label ?? "Vehicle"}`}
            detail="Change it on the previous step"
            divider={false}
            onPress={router.canGoBack() ? () => router.back() : undefined}
          />
        </Card>
      </Section>
    </AppScreen>
  );
}
