import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { brandColors } from "@norte/shared";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text } from "react-native";

import { AuthShell, STEP_COMPLETE_MS, authStepsFor } from "@/components/auth-shell";
import { font } from "@/components/kit";
import { Button, ErrorText, Field } from "@/components/ui";
import { consumeSignOutReason } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { haptics } from "@/lib/haptics";
import { cleanPhoneInput, phoneDigitsNeeded, phoneInputError, toE164Philippines } from "@/lib/phone";
import { useSide } from "@/lib/side-context";

/** What the screen says for each side (F1.14); "order" until the person chose. */
const COPY = {
  customer: {
    headline: "Every errand,\none local app.",
    tag: "Shop and Delivery in Bogo City.",
    heroArt: "list",
    change: "Want to ride instead?",
  },
  rider: {
    headline: "Run errands,\nearn nearby.",
    tag: "Shop and Delivery jobs in Bogo.",
    heroArt: "job",
    change: "Want to order instead?",
  },
} as const;

export default function PhoneScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ config?: string }>();
  const { sendPhoneOtp, supabaseConfigured } = useAuth();
  const { side, intent, setIntent } = useSide();
  const going = intent === "rider" ? "rider" : "customer";
  const copy = COPY[going];

  // Digits only, as typed: 9…, 09… or 639….
  const [phone, setPhone] = useState("");
  // Signed out after too many wrong PINs (F1.12): say so once.
  const [error, setError] = useState<string | null>(() =>
    consumeSignOutReason() === "pin" ? "Too many wrong PINs. Sign in again with a code." : null,
  );
  const [loading, setLoading] = useState(false);
  const [completing, setCompleting] = useState(false);
  // Stay completed until this screen is left (resetting first made the node
  // pop, revert, then complete again on the next screen). Reset only when the
  // person comes back here, e.g. via "Change number".
  useFocusEffect(
    useCallback(() => {
      setCompleting(false);
    }, []),
  );

  async function onSend() {
    if (completing || loading) return;
    setError(null);
    setLoading(true);
    const result = await sendPhoneOtp(phone);
    setLoading(false);
    if (result.error) {
      haptics.error();
      setError(result.error);
      return;
    }
    // The keyboard stays up: the code screen focuses its boxes straight away.
    setCompleting(true);
    await new Promise((resolve) => setTimeout(resolve, STEP_COMPLETE_MS));
    router.push({
      pathname: "/(auth)/verify",
      params: { phone: result.e164 },
    });
  }

  const missingConfig = params.config === "missing" || !supabaseConfigured;
  const needed = phoneDigitsNeeded(phone);
  const phoneError = phoneInputError(phone);
  const ready = toE164Philippines(phone) !== null && !missingConfig;

  return (
    <AuthShell
      completing={completing}
      progress={phoneError ? 0 : phone.length / needed}
      tag={copy.tag}
      headline={copy.headline}
      heroArt={copy.heroArt}
      steps={authStepsFor(side)}
      step={0}
      title="Sign in"
      subtitle="Enter your mobile number and we'll text you a code. New here? The same code creates your account."
      below={
        <Pressable
          accessibilityRole="button"
          onPress={() => setIntent(going === "rider" ? "customer" : "rider")}
          disabled={loading || completing}
          style={styles.change}
        >
          <Text style={styles.changeText}>{copy.change}</Text>
        </Pressable>
      }
      footnote="Your number is only used to sign you in and to reach you during an errand."
      footnoteIcon="lock-closed-outline"
    >
      {missingConfig ? (
        <ErrorText>
          {__DEV__
            ? "Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in apps/mobile/.env"
            : "Sign-in isn't available right now. Try again later."}
        </ErrorText>
      ) : null}

      <Field
        prefix="+63"
        value={phone}
        onChangeText={(text) => {
          setPhone(cleanPhoneInput(text));
          if (error) setError(null);
        }}
        invalid={!!phoneError}
        placeholder="9xx xxx xxxx"
        accessibilityLabel="Mobile number"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        returnKeyType="send"
        onSubmitEditing={() => ready && !loading && onSend()}
        editable={!missingConfig}
      />
      {phoneError ? <ErrorText>{phoneError}</ErrorText> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button
        label="Send code"
        icon="arrow-forward"
        onPress={onSend}
        loading={loading}
        disabled={!ready}
      />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  change: {
    minHeight: 44,
    marginTop: 8,
    alignSelf: "center",
    justifyContent: "center",
  },
  changeText: {
    fontSize: 15,
    fontFamily: font.semibold,
    color: brandColors.sunsetCoral,
  },
});
