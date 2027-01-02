import { pinProblem } from "@norte/shared";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";

import { AuthShell } from "@/components/auth-shell";
import { PinPad } from "@/components/lock/PinPad";
import { Button } from "@/components/ui";
import { appLockSupported, useAppLock } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { biometricsAvailable } from "@/lib/biometrics";
import { haptics } from "@/lib/haptics";
import { useSide } from "@/lib/side-context";
import { useSignUpBack } from "@/lib/use-sign-up-back";

type Mode = "required" | "offer" | "change";
type Stage = "current" | "choose" | "confirm" | "biometrics";

const TITLES: Record<Stage, string> = {
  current: "Enter your current PIN",
  choose: "Choose a 4-digit PIN",
  confirm: "Enter it again",
  biometrics: "Use fingerprint or face to unlock?",
};

/**
 * Set or change the app lock PIN (F1.12, ADR-042). `required`: riders, no way past it.
 * `offer`: a customer chose "Set a PIN". `change`: from Account; asks the current PIN first.
 * PINs live only in this screen's memory until saved as a hash.
 */
export default function SetPinScreen() {
  const { status } = useAppLock();
  // Never under the lock: a link to this screen must not take a new PIN before the old one was asked.
  if (status === "locked" || status === "unknown") return null;
  return <SetPin />;
}

function SetPin() {
  const router = useRouter();
  const { session, profile } = useAuth();
  const { riderStart, setSide } = useSide();
  const { hasLock, setupPin, unlockWithPin, setBiometricsEnabled } = useAppLock();
  const params = useLocalSearchParams<{ mode?: string; back?: string }>();
  const mode: Mode =
    params.mode === "offer" || params.mode === "change"
      ? params.mode
      : "required";

  const fromAccount = mode === "change" || params.back === "1";
  const [stage, setStage] = useState<Stage>(
    // A PIN already set is always asked first, whatever the link says.
    mode === "change" || hasLock ? "current" : "choose",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<string | null>(null);

  // Back leaves when the PIN is saved or optional, and returns a customer who tapped "Become a rider" to ordering.
  // Anyone else must set a PIN, so Back offers to sign out.
  const leavable = stage === "biometrics" || mode === "offer";
  const backToOrdering = riderStart && !!profile?.displayName;

  function finish() {
    Keyboard.dismiss();
    // From Account (change, or set with back=1): return there. Otherwise let the entry route decide.
    if (fromAccount && router.canGoBack()) router.back();
    else router.replace("/");
  }

  async function onBack() {
    if (busy) return;
    if (!leavable) await setSide("customer");
    finish();
  }

  useSignUpBack(
    appLockSupported && !fromAccount,
    leavable || backToOrdering ? () => void onBack() : undefined,
  );

  if (!appLockSupported) return <Redirect href="/" />;
  // During sign-up, useSignUpBack returns to the phone step.
  if (!session) return fromAccount ? <Redirect href="/(auth)/phone" /> : null;

  async function onPin(pin: string) {
    try {
      await handlePin(pin);
    } catch {
      // SecureStore or hashing failed: nothing was saved; start the step again.
      haptics.error();
      first.current = null;
      if (stage === "confirm") setStage("choose");
      setError("Couldn't save your PIN. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePin(pin: string) {
    setError(null);
    if (stage === "current") {
      setBusy(true);
      const result = await unlockWithPin(pin);
      setBusy(false);
      if (result.ok) setStage("choose");
      else if (!result.signOut) {
        haptics.error();
        setError(
          `Wrong PIN. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? "try" : "tries"} left.`,
        );
      }
      return;
    }
    if (stage === "choose") {
      if (pinProblem(pin)) {
        haptics.error();
        setError("Pick a PIN that's harder to guess.");
        return;
      }
      first.current = pin;
      setStage("confirm");
      return;
    }
    if (pin !== first.current) {
      haptics.error();
      first.current = null;
      setStage("choose");
      setError("PINs don't match. Try again.");
      return;
    }
    setBusy(true);
    await setupPin(pin);
    first.current = null;
    haptics.success();
    const canUseBiometrics = mode !== "change" && (await biometricsAvailable());
    setBusy(false);
    if (canUseBiometrics) {
      Keyboard.dismiss();
      setStage("biometrics");
    } else finish();
  }

  async function onBiometrics(on: boolean) {
    setBusy(true);
    try {
      if (on) await setBiometricsEnabled(true);
    } catch {
      // The PIN is saved; fingerprint can be turned on later in Account.
    } finally {
      setBusy(false);
    }
    finish();
  }

  return (
    <AuthShell
      compact
      tag={
        mode === "required"
          ? "Riders keep their app locked."
          : "Only you can open Norte on this phone."
      }
      headline={mode === "change" ? "Change\nyour PIN" : "Lock\nyour app"}
      heroBack={
        fromAccount && router.canGoBack()
          ? { label: "Account", onPress: () => router.back() }
          : undefined
      }
      title={TITLES[stage]}
      subtitle={
        stage === "biometrics"
          ? "Your PIN still works whenever you'd rather type it."
          : "You'll use it to open Norte instead of waiting for an SMS code."
      }
      footer={
        stage === "biometrics" ? (
          <View style={styles.buttons}>
            <Button
              label="Use it"
              icon="finger-print"
              onPress={() => void onBiometrics(true)}
              loading={busy}
            />
            <Button
              label="Not now"
              variant="ghost"
              onPress={() => void onBiometrics(false)}
              disabled={busy}
            />
          </View>
        ) : undefined
      }
    >
      {stage === "biometrics" ? null : (
        <PinPad
          key={stage}
          onComplete={(pin) => void onPin(pin)}
          error={error}
          disabled={busy}
          accessibilityLabel={`${TITLES[stage]}, 4 digits`}
        />
      )}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 10 },
});
