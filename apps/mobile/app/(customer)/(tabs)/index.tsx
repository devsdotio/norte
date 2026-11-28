import { PHASE1_BOGO } from "@sugo/shared";
import { Text, View } from "react-native";

import { Button, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";

export default function CustomerHomeScreen() {
  const { user, signOut } = useAuth();

  return (
    <Screen>
      <Title>Bogo pilot</Title>
      <Subtitle>
        Customer flavor (ADR-002). Pabili + Padeliver flows land in Sprint 2 (F2.x).
      </Subtitle>

      <View style={{ marginBottom: 16 }}>
        <Text style={{ color: "#94A3B8", marginBottom: 4 }}>Signed in</Text>
        <Text style={{ color: "#E2E8F0", fontSize: 16 }}>{user?.phone ?? user?.id}</Text>
      </View>

      <View style={{ marginBottom: 24 }}>
        <Text style={{ color: "#94A3B8", marginBottom: 4 }}>Zone</Text>
        <Text style={{ color: "#E2E8F0", fontSize: 16 }}>
          {PHASE1_BOGO.zoneSlug} · delivery from ₱{PHASE1_BOGO.deliveryFeeBasePhp}
        </Text>
      </View>

      <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
    </Screen>
  );
}