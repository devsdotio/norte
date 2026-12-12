import { appLockRequiredFor } from "@norte/shared";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Switch } from "react-native";

import {
  Card,
  Dialog,
  KitButton,
  ListRow,
  Section,
  color,
} from "@/components/kit";
import { PinPad } from "@/components/lock/PinPad";
import { appLockSupported, useAppLock } from "@/lib/app-lock-context";
import { biometricsAvailable } from "@/lib/biometrics";
import { useSide } from "@/lib/side-context";
import { isRiderRow } from "@/lib/side-state";

const switchColors = {
  trackColor: { false: color.border, true: color.coral },
  thumbColor: color.white,
  ios_backgroundColor: color.border,
};

/**
 * "App lock" in Account (F1.12, ADR-042): change the PIN, turn fingerprint/face on or off and, for
 * accounts with no rider row, turn the lock off. Wrong PINs here count toward the same 5 tries.
 */
export function AppLockSettings() {
  const router = useRouter();
  const { hasLock, biometrics, setBiometricsEnabled, removeLock } =
    useAppLock();
  const { standing, riderStart } = useSide();
  // A rider row (or "Become a rider") requires the lock on either side; "Turn off" only once the
  // standing is read and there is no rider row.
  const required =
    riderStart || (isRiderRow(standing) && appLockRequiredFor(standing));
  const mayTurnOff = standing === null && !required;
  const [canUseBiometrics, setCanUseBiometrics] = useState(false);
  const [turningOff, setTurningOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void biometricsAvailable().then((ok) => {
      if (!cancelled) setCanUseBiometrics(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!appLockSupported) return null;
  if (!hasLock && required) return null;

  async function onTurnOff(pin: string) {
    setBusy(true);
    let result;
    try {
      result = await removeLock(pin);
    } catch {
      setError("Couldn't check your PIN. Try again.");
      return;
    } finally {
      setBusy(false);
    }
    if (result.ok) {
      setTurningOff(false);
      setError(null);
    } else if (!result.signOut) {
      setError(
        `Wrong PIN. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? "try" : "tries"} left.`,
      );
    }
  }

  return (
    <Section title="App lock">
      <Card flush>
        {hasLock ? (
          <>
            <ListRow
              icon="keypad-outline"
              label="Change PIN"
              detail="Used to open Norte instead of an SMS code."
              onPress={() => router.push("/(auth)/set-pin?mode=change" as Href)}
              divider={canUseBiometrics || mayTurnOff}
            />
            {canUseBiometrics ? (
              <ListRow
                icon="finger-print"
                label="Fingerprint / face"
                detail="Unlock without typing your PIN."
                divider={mayTurnOff}
                right={
                  <Switch
                    {...switchColors}
                    accessibilityLabel="Fingerprint or face unlock"
                    value={biometrics}
                    onValueChange={(on) => void setBiometricsEnabled(on)}
                  />
                }
              />
            ) : null}
            {!mayTurnOff ? null : (
              <ListRow
                icon="lock-open-outline"
                label="Turn off app lock"
                divider={false}
                onPress={() => {
                  setError(null);
                  setTurningOff(true);
                }}
              />
            )}
          </>
        ) : (
          <ListRow
            icon="lock-closed-outline"
            label="Set a PIN"
            detail="Use a PIN or fingerprint so no one else can open Norte on this phone."
            divider={false}
            onPress={() =>
              router.push("/(auth)/set-pin?mode=offer&back=1" as Href)
            }
          />
        )}
      </Card>
      <Dialog
        visible={turningOff}
        icon="lock-open-outline"
        title="Turn off app lock?"
        body="Enter your PIN. Anyone with this phone will be able to open Norte."
        onDismiss={() => setTurningOff(false)}
        actions={
          <KitButton
            label="Cancel"
            variant="outline"
            onPress={() => setTurningOff(false)}
          />
        }
      >
        {turningOff ? (
          <PinPad
            tone="light"
            onComplete={(pin) => void onTurnOff(pin)}
            error={error}
            disabled={busy}
            accessibilityLabel="PIN, 4 digits"
          />
        ) : null}
      </Dialog>
    </Section>
  );
}
