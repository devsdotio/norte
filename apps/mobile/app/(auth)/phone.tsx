import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Keyboard } from "react-native";

import { AuthShell, STEP_COMPLETE_MS, authStepsFor } from "@/components/auth-shell";
import { Button, ErrorText, Field } from "@/components/ui";
import { consumeSignOutReason } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { getAppFlavor } from "@/lib/flavor";
import { haptics } from "@/lib/haptics";

export default function PhoneScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ config?: string }>();
  const { sendPhoneOtp, supabaseConfigured } = useAuth();
  const isRider = getAppFlavor() === "rider";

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
    // Close the keyboard while the step completes, so the next step opens
    // without it (the code screen waits for a tap on the digit boxes).
    Keyboard.dismiss();
    setCompleting(true);
    await new Promise((resolve) => setTimeout(resolve, STEP_COMPLETE_MS));
    router.push({
      pathname: "/(auth)/verify",
      params: { phone: result.e164 },
    });
  }

  const missingConfig = params.config === "missing" || !supabaseConfigured;
  const digits = phone.replace(/\D/g, "");

  return (
    <AuthShell
      completing={completing}
      // A PH mobile is 10 digits after +63 (11 when typed with a leading 0).
      progress={digits.length / (digits.startsWith("0") ? 11 : 10)}
      tag={isRider ? "Take Pabili and Padeliver jobs in Bogo City." : "Pabili and Padeliver in Bogo City."}
      headline={isRider ? "Ride with us,\nearn in Bogo." : "Every errand,\none local app."}
      steps={authStepsFor(getAppFlavor())}
      step={0}
      title="Sign in"
      subtitle={
        isRider
          ? "Enter your mobile number to sign in or register as a rider."
          : "Enter your mobile number and we'll text you a code. New here? The same code creates your account."
      }
      heroArt="list"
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
        onChangeText={setPhone}
        placeholder="9xx xxx xxxx"
        accessibilityLabel="Mobile number"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        returnKeyType="send"
        onSubmitEditing={() => digits.length >= 10 && !missingConfig && !loading && onSend()}
        editable={!missingConfig}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button
        label="Send code"
        icon="arrow-forward"
        onPress={onSend}
        loading={loading}
        disabled={missingConfig || digits.length < 10}
      />
    </AuthShell>
  );
}
