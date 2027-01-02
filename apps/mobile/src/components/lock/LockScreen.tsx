import { useEffect, useState, type ReactNode } from "react";
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NorteArt } from "@/components/art";
import { FadeIn, Icon, KitButton, LogoMark, TOUCH, color, font, radius, space, type } from "@/components/kit";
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
  // Mounted fresh each time the lock shows, so the choice and the error start over.
  return <Locked />;
}

function Locked() {
  const { biometrics, unlockWithPin, unlockWithBiometrics, forgotPin } =
    useAppLock();
  const insets = useSafeAreaInsets();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // With fingerprint or face on, the person picks a way in first: no prompt opens by itself over the PIN.
  const [typing, setTyping] = useState(!biometrics);

  // Android Back would move the hidden screens underneath: it only goes back to the choice while locked.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (biometrics) {
        setError(null);
        setTyping(false);
      }
      return true;
    });
    return () => sub.remove();
  }, [biometrics]);

  async function onBiometrics() {
    setError(null);
    setBusy(true);
    try {
      if (!(await unlockWithBiometrics())) setError("Norte is still locked. Try again, or use your PIN.");
    } catch {
      setError("Norte is still locked. Try again, or use your PIN.");
    } finally {
      setBusy(false);
    }
  }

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
      message: "You'll get a new SMS code, then set a new PIN.",
      confirmLabel: "Sign in again",
    });
    if (ok) await forgotPin();
  }

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.root]}
      accessibilityViewIsModal
    >
      {/* Opaque blue behind the sheet, never the app itself: nothing private shows while it is locked. */}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <View style={[styles.above, { paddingTop: insets.top }]}>
          {typing ? (
            <LogoMark variant="onBlue" size={56} decorative />
          ) : (
            <NorteArt name="verified" size={220} backdrop={false} label="" />
          )}
        </View>
        {/* In place, not the kit's Sheet: that one hides while the app is locked. */}
        <FadeIn distance={SHEET_RISE} style={[styles.sheet, { paddingBottom: SHEET_RISE + insets.bottom + space.xl }]}>
          <View style={styles.head}>
            <Text style={styles.title} accessibilityRole="header">
              {typing ? "Enter your PIN" : "Welcome back"}
            </Text>
            {typing ? null : <Text style={styles.body}>How do you want to open Norte?</Text>}
          </View>
          {typing ? (
            <>
              <PinPad
                tone="light"
                onComplete={(pin) => void onPin(pin)}
                error={error}
                disabled={busy}
                accessibilityLabel="PIN, 4 digits"
              />
              <View style={styles.links}>
                {biometrics ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      Keyboard.dismiss();
                      setError(null);
                      setTyping(false);
                    }}
                    style={styles.link}
                  >
                    <Icon name="finger-print" size={20} color={color.blue} />
                    <Text style={styles.linkText}>Use fingerprint or face</Text>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" onPress={() => void onForgot()} style={styles.link}>
                  <Text style={styles.linkText}>Forgot PIN?</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.choices}>
              {error ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {error}
                </Text>
              ) : null}
              <KitButton
                variant="accent"
                icon="finger-print"
                label="Fingerprint or face"
                onPress={() => void onBiometrics()}
                disabled={busy}
              />
              <KitButton
                variant="outline"
                icon="keypad"
                label="PIN"
                onPress={() => {
                  setError(null);
                  setTyping(true);
                }}
                disabled={busy}
              />
            </View>
          )}
        </FadeIn>
      </KeyboardAvoidingView>
    </View>
  );
}

/** How far the sheet slides up; it runs this much past the bottom edge, so no blue shows under it meanwhile. */
const SHEET_RISE = 48;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  root: {
    backgroundColor: color.blue,
    zIndex: 1000,
    elevation: 1000,
    overflow: "hidden",
  },
  above: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  sheet: {
    marginBottom: -SHEET_RISE,
    paddingHorizontal: space.xxl,
    paddingTop: space.xxl,
    gap: space.xl,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: color.card,
  },
  head: { alignItems: "center", gap: space.xs },
  title: { ...type.title, color: color.text, textAlign: "center" },
  body: { ...type.body, color: color.textMuted, textAlign: "center" },
  choices: { gap: space.md },
  error: { ...type.label, color: color.danger, textAlign: "center" },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: space.md },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH,
    paddingHorizontal: space.sm,
  },
  linkText: { ...type.label, fontFamily: font.semibold, color: color.blue },
});
