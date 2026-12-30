import { Redirect, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text } from "react-native";

import { NorteArt } from "@/components/art";
import { AuthShell } from "@/components/auth-shell";
import { font } from "@/components/kit";
import { Button } from "@/components/ui";
import { appLockSupported, markAppLockOffered } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { useSignUpBack } from "@/lib/use-sign-up-back";
import { brandColors } from "@norte/shared";

/** Customers, once after sign-up (F1.12): offer a PIN or fingerprint, or skip. Never shown again. */
export default function ProtectScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  // Sign-up is done here: Back is the same as Skip.
  useSignUpBack(appLockSupported && !!user, () => {
    if (!busy) void answer(false);
  });

  if (!appLockSupported || !user) return <Redirect href="/" />;
  const userId = user.id;

  async function answer(setPin: boolean) {
    setBusy(true);
    await markAppLockOffered(userId);
    setBusy(false);
    if (setPin) router.replace("/(auth)/set-pin?mode=offer" as Href);
    else router.replace("/(customer)/(tabs)");
  }

  return (
    <AuthShell
      compact
      tag="Shop and Delivery in Bogo City."
      headline={"Keep it\nyours"}
      title="Protect your account"
      subtitle="Use a PIN or fingerprint so no one else can open Norte on this phone."
      footer={
        <>
          <Button
            label="Set a PIN"
            icon="lock-closed"
            onPress={() => void answer(true)}
            loading={busy}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityHint="You can turn it on later in Account."
            onPress={() => void answer(false)}
            disabled={busy}
            hitSlop={8}
            style={styles.skip}
          >
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        </>
      }
    >
      <NorteArt name="verified" size={150} label="" style={{ alignSelf: "center" }} />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  skip: {
    alignSelf: "center",
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  skipText: {
    fontSize: 15,
    fontFamily: font.semibold,
    color: brandColors.sunsetCoral,
  },
});
