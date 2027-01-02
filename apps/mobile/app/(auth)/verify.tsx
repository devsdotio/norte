import { brandColors, graphiteColors } from "@norte/shared";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";

import { AuthShell, STEP_COMPLETE_MS, authStepsFor } from "@/components/auth-shell";
import { OtpField } from "@/components/otp-field";
import { Button, ErrorText } from "@/components/ui";
import { ContactNorte } from "@/features/shared/ContactNorte";
import { useAuth } from "@/lib/auth-context";
import { formatPhoneE164 } from "@/lib/phone";
import { haptics } from "@/lib/haptics";
import { useRiderEntryRetry } from "@/lib/rider-entry";
import { useSide } from "@/lib/side-context";
import { useAdvance } from "@/lib/use-advance";
import { font, Icon } from "@/components/kit";
import { goBack } from "@/lib/go-back";

const CODE_LENGTH = 6;

const RESEND_SECONDS = 30;

export default function VerifyScreen() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { sendPhoneOtp, verifyPhoneOtp, refreshProfile } = useAuth();
  const { side, startSignIn } = useSide();
  const retryRiderEntry = useRiderEntryRetry();
  // Where to go next is the app's one entry rule (name, place, rider step or Home), read from the account state
  // the app loads anyway as the session arrives: no second fetch, and no detour through the entry screen.
  const { advance, stuck } = useAdvance("/(auth)/verify");

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [resending, setResending] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const verified = completing || !!stuck;

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);

  async function verify(value: string) {
    // One verification at a time: the 6th digit auto-verifies, and a tap on
    // "Verify code" meanwhile used to start a second one (and a second finish).
    if (verified || loading) return;
    if (!phone) {
      setError("Missing phone — go back and request a new code.");
      return;
    }
    setError(null);
    setNotice(null);
    setLoading(true);
    // The session this starts is a sign-in: the choice from the welcome screen opens its side (F1.14).
    startSignIn();
    const result = await verifyPhoneOtp(phone, value);
    setLoading(false);
    if (result.error) {
      haptics.error();
      setError(result.error);
      setCode("");
      return;
    }
    haptics.success();
    // The next step starts without a keyboard; close it while the step completes.
    Keyboard.dismiss();
    setCompleting(true);
    // Let the step's completion play, then move on as soon as the account has loaded (usually already).
    await new Promise((resolve) => setTimeout(resolve, STEP_COMPLETE_MS));
    advance();
  }

  /** Signed in, but the account didn't load in time: read it again and carry on. */
  async function onContinue() {
    setLoading(true);
    // Either the profile or the rider standing may not have loaded: read both again.
    retryRiderEntry();
    await refreshProfile();
    setLoading(false);
    advance();
  }

  function onChangeCode(value: string) {
    setCode(value);
    if (error) setError(null);
    if (value.length === CODE_LENGTH && !loading && !verified) void verify(value);
  }

  async function onResend() {
    if (!phone || secondsLeft > 0 || resending) return;
    setError(null);
    setNotice(null);
    setResending(true);
    const result = await sendPhoneOtp(phone);
    setResending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setCode("");
    setNotice("New code sent.");
    setSecondsLeft(RESEND_SECONDS);
  }

  const canResend = secondsLeft <= 0 && !resending;

  return (
    <AuthShell
      completing={verified}
      progress={verified ? 1 : code.length / CODE_LENGTH}
      tag="Shop and Delivery in Bogo City."
      headline={"Check your\nmessages."}
      heroArt="sms"
      steps={authStepsFor(side)}
      step={1}
      title="Enter the code"
      subtitle={`We sent a ${CODE_LENGTH}-digit code to ${phone ? formatPhoneE164(phone) : "your phone"}.`}
      below={
        <>
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !canResend }}
              onPress={onResend}
              disabled={!canResend}
              hitSlop={8}
              style={styles.link}
            >
              <Icon
                name="refresh"
                size={16}
                color={canResend ? brandColors.sunsetCoral : graphiteColors.textMuted}
              />
              <Text style={[styles.linkText, !canResend && styles.linkTextMuted]}>
                {resending
                  ? "Sending…"
                  : secondsLeft > 0
                    ? `Resend code in 0:${String(secondsLeft).padStart(2, "0")}`
                    : "Resend code"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => goBack("/(auth)/phone")}
              hitSlop={8}
              style={styles.link}
            >
              <Icon name="create-outline" size={16} color={brandColors.sunsetCoral} />
              <Text style={styles.linkText}>Change number</Text>
            </Pressable>
          </View>
          {secondsLeft <= 0 ? <ContactNorte compact /> : null}
        </>
      }
    >
      <OtpField
        value={code}
        onChangeText={onChangeCode}
        length={CODE_LENGTH}
        autoFocus
        error={!!error}
      />
      {error || stuck ? <ErrorText>{(error ?? stuck) as string}</ErrorText> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      {stuck ? (
        <Button label="Continue" icon="arrow-forward" onPress={() => void onContinue()} loading={loading} />
      ) : (
        <Button
          label="Verify code"
          icon="checkmark"
          onPress={() => verify(code)}
          loading={loading || completing}
          disabled={code.length < CODE_LENGTH}
        />
      )}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  notice: {
    color: graphiteColors.textSubtle,
    marginTop: 4,
    marginBottom: 8,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 16,
  },
  link: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  linkText: {
    fontSize: 15,
    fontFamily: font.semibold,
    color: brandColors.sunsetCoral,
  },
  linkTextMuted: {
    color: graphiteColors.textMuted,
  },
});
