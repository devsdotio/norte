import { brandColors, graphiteColors } from "@norte/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { AuthShell, authStepsFor } from "@/components/auth-shell";
import { OtpField } from "@/components/otp-field";
import { Button, ErrorText } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { maskPhoneE164 } from "@/lib/phone";
import { getAppFlavor } from "@/lib/flavor";
import { haptics } from "@/lib/haptics";
import { font, Icon } from "@/components/kit";

const CODE_LENGTH = 6;
const RESEND_SECONDS = 30;

export default function VerifyScreen() {
  const router = useRouter();
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { sendPhoneOtp, verifyPhoneOtp } = useAuth();
  const isRider = getAppFlavor() === "rider";

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);

  async function verify(value: string) {
    if (!phone) {
      setError("Missing phone — go back and request a new code.");
      return;
    }
    setError(null);
    setNotice(null);
    setLoading(true);
    const result = await verifyPhoneOtp(phone, value);
    setLoading(false);
    if (result.error) {
      haptics.error();
      setError(result.error);
      setCode("");
      return;
    }
    haptics.success();
    // Customers go through the entry gate, which sends new ones to the location step.
    router.replace(isRider ? "/(rider)/gate" : "/");
  }

  function onChangeCode(value: string) {
    setCode(value);
    if (error) setError(null);
    if (value.length === CODE_LENGTH && !loading) void verify(value);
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
      tag={isRider ? "Take Pabili and Padeliver jobs in Bogo City." : "Pabili and Padeliver in Bogo City."}
      headline={"Check your\nmessages."}
      heroIcon="chatbubble-ellipses"
      steps={authStepsFor(getAppFlavor())}
      step={1}
      title="Enter the code"
      subtitle={`We sent a ${CODE_LENGTH}-digit code to ${phone ? maskPhoneE164(phone) : "your phone"}.`}
    >
      <OtpField
        value={code}
        onChangeText={onChangeCode}
        length={CODE_LENGTH}
        autoFocus
        error={!!error}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      <Button
        label="Verify code"
        icon="checkmark"
        onPress={() => verify(code)}
        loading={loading}
        disabled={code.length < CODE_LENGTH}
      />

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
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.link}
        >
          <Icon name="create-outline" size={16} color={brandColors.sunsetCoral} />
          <Text style={styles.linkText}>Change number</Text>
        </Pressable>
      </View>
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
