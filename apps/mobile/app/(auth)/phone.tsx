import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { AuthShell, authStepsFor } from "@/components/auth-shell";
import { Button, ErrorText, Field } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { getAppFlavor } from "@/lib/flavor";
import { haptics } from "@/lib/haptics";

export default function PhoneScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ config?: string }>();
  const { sendPhoneOtp, supabaseConfigured } = useAuth();
  const isRider = getAppFlavor() === "rider";

  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSend() {
    setError(null);
    setLoading(true);
    const result = await sendPhoneOtp(phone);
    setLoading(false);
    if (result.error) {
      haptics.error();
      setError(result.error);
      return;
    }
    router.push({
      pathname: "/(auth)/verify",
      params: { phone: result.e164 },
    });
  }

  const missingConfig = params.config === "missing" || !supabaseConfigured;
  const digits = phone.replace(/\D/g, "");

  return (
    <AuthShell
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
      heroIcon={isRider ? "bicycle" : "basket"}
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
