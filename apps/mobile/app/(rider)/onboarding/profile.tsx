import { KycStatus, VehicleTier } from "@norte/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Text } from "react-native";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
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
      setError("Enter your name as shown to customers.");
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

  return (
    <Screen>
      <Title>Almost there</Title>
      <Subtitle>
        We&apos;ll create your rider profile with KYC status &quot;{KycStatus.Pending}&quot; so ops
        can review you in web-admin.
      </Subtitle>

      <Field
        value={displayName}
        onChangeText={setDisplayName}
        placeholder="Display name"
        autoComplete="name"
        textContentType="name"
      />
      <Text style={{ color: "#94A3B8", marginBottom: 12 }}>Vehicle tier: {tier}</Text>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button
        label="Submit for KYC review"
        onPress={onSubmit}
        loading={loading}
        disabled={displayName.trim().length < 2}
      />
    </Screen>
  );
}