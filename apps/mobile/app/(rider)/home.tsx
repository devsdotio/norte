import { KycStatus } from "@sugo/shared";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Button, ErrorText, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { fetchOwnRiderProfile, type RiderProfileRow } from "@/lib/rider-profile";
import { tierCapForVehicle } from "@sugo/shared";

export default function RiderHomeScreen() {
  const { user, signOut } = useAuth();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    fetchOwnRiderProfile(user.id)
      .then(setProfile)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Failed to load profile");
      });
  }, [user]);

  const kycLabel =
    profile?.kycStatus === KycStatus.Approved
      ? "Approved — you can go online when F6.1 UI ships"
      : profile?.kycStatus === KycStatus.Pending
        ? "Pending admin review (check /kyc in web-admin)"
        : (profile?.kycStatus ?? KycStatus.Pending);

  return (
    <Screen>
      <Title>Rider home</Title>
      <Subtitle>Bogo pilot · rider flavor. Float declare & job feed arrive in Sprint 2.</Subtitle>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <View style={{ marginBottom: 16 }}>
        <Text style={{ color: "#94A3B8" }}>Phone</Text>
        <Text style={{ color: "#E2E8F0", fontSize: 16 }}>{user?.phone ?? "—"}</Text>
      </View>

      {profile ? (
        <View style={{ marginBottom: 24 }}>
          <Text style={{ color: "#94A3B8" }}>KYC</Text>
          <Text style={{ color: "#E2E8F0", fontSize: 16 }}>{kycLabel}</Text>
          <Text style={{ color: "#94A3B8", marginTop: 12 }}>Tier {profile.vehicleTier} float cap</Text>
          <Text style={{ color: "#E2E8F0", fontSize: 16 }}>
            ₱{tierCapForVehicle(profile.vehicleTier).toLocaleString("en-PH")}
          </Text>
        </View>
      ) : null}

      <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
    </Screen>
  );
}