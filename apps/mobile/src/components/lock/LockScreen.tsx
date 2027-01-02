import { brandColors, graphiteColors } from "@norte/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Icon } from "@/components/kit/Icon";
import { LogoMark } from "@/components/kit/logo";
import { font } from "@/components/kit/theme";
import { useAppLock } from "@/lib/app-lock-context";
import { confirmAction } from "@/lib/confirm";

import { PinPad } from "./PinPad";

/**
 * Full-screen app lock over the router (F1.12, ADR-042). The screens underneath stay mounted, so
 * location sharing and live updates keep running while it shows.
 */
/**
 * The app's screens while the lock shows: still mounted and running, but hidden from screen readers
 * (Android has no accessibilityViewIsModal), so nothing under the lock can be read or tapped.
 * `collapsable={false}`: otherwise React Native leaves this plain view out of the native tree and adds it back when
 * importantForAccessibility changes, moving the whole app into a new parent in the same update that inserts the
 * lock cover. That crashed Android right after a sign-in ("addViewAt: failed to insert view").
 */
export function HideWhileLocked({ children }: { children: ReactNode }) {
  const { status } = useAppLock();
  const hidden = status === "locked" || status === "unknown";
  return (
    <View
      collapsable={false}
      style={styles.fill}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      accessibilityElementsHidden={hidden}
    >
      {children}
    </View>
  );
}

export function LockScreen() {
  const { status } = useAppLock();
  if (status === "unknown")
    return <View style={[StyleSheet.absoluteFill, styles.root]} />;
  if (status !== "locked") return null;
  // Mounted fresh each time the lock shows, so the error and the one fingerprint prompt start over.
  return <Locked />;
}

function Locked() {
  const { biometrics, unlockWithPin, unlockWithBiometrics, forgotPin } =
    useAppLock();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prompted = useRef(false);

  // Android Back would move the hidden screens underneath; swallow it while locked.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (biometrics && !prompted.current) {
      prompted.current = true;
      void unlockWithBiometrics();
    }
  }, [biometrics, unlockWithBiometrics]);

  async function onPin(pin: string) {
    setBusy(true);
    let result;
    try {
      result = await unlockWithPin(pin);
    } catch {
      setError("Couldn't check your PIN. Try again.");
      return;
    } finally {
      setBusy(false);
    }
    if (result.ok) {
      Keyboard.dismiss();
      return;
    }
    if (!result.signOut) {
      setError(
        `Wrong PIN. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? "try" : "tries"} left.`,
      );
    }
  }

  async function onForgot() {
    const ok = await confirmAction({
      title: "Forgot your PIN?",
      message: "You'll get a new SMS code.",
      confirmLabel: "Sign in again",
    });
    if (ok) await forgotPin();
  }

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.root]}
      accessibilityViewIsModal
    >
      {/* The PIN pad opens the keyboard at once: keep the dots and the other ways in above it. */}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.top}>
          <LogoMark size={56} decorative />
          <Text style={styles.title} accessibilityRole="header">
            Enter your PIN
          </Text>
        </View>
        <PinPad
          onComplete={(pin) => void onPin(pin)}
          error={error}
          disabled={busy}
          accessibilityLabel="PIN, 4 digits"
        />
        <View style={styles.actions}>
          {biometrics ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Unlock with fingerprint or face"
              onPress={() => void unlockWithBiometrics()}
              style={styles.action}
            >
              <Icon name="finger-print" size={22} color={brandColors.white} />
              <Text style={styles.actionText}>Use fingerprint or face</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => void onForgot()}
            style={styles.action}
          >
            <Text style={styles.link}>Forgot PIN?</Text>
          </Pressable>
        </View>
      </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  root: {
    backgroundColor: brandColors.graphiteNavy,
    zIndex: 1000,
    elevation: 1000,
  },
  safe: { flex: 1, justifyContent: "center", paddingHorizontal: 24, gap: 24 },
  top: { alignItems: "center", gap: 16 },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: font.bold,
    color: brandColors.white,
  },
  actions: { alignItems: "center", gap: 8 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  actionText: {
    fontSize: 16,
    fontFamily: font.semibold,
    color: brandColors.white,
  },
  link: {
    fontSize: 15,
    fontFamily: font.medium,
    color: graphiteColors.textSubtle,
    textDecorationLine: "underline",
  },
});
