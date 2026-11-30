import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { getAppFlavor } from "@/lib/flavor";

export default function PhoneScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ config?: string }>();
  const { sendPhoneOtp, supabaseConfigured } = useAuth();
  const flavor = getAppFlavor();

  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSend() {
    setError(null);
    setLoading(true);
    const result = await sendPhoneOtp(phone);
    setLoading(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    router.push({
      pathname: "/(auth)/verify",
      params: { phone: result.e164 },
    });
  }

  const missingConfig = params.config === "missing" || !supabaseConfigured;

  return (
    <Screen>
      <Title>{flavor === "rider" ? "Norte Rider" : "Norte"}</Title>
      <Subtitle>
        {flavor === "rider"
          ? "Sign in with your mobile number to register for Bogo deliveries."
          : "Pasabuy and padeliver in Bogo — sign in with your phone."}
      </Subtitle>

      {missingConfig ? (
        <ErrorText>
          Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in apps/mobile/.env
        </ErrorText>
      ) : null}

      <Field
        value={phone}
        onChangeText={setPhone}
        placeholder="09xx xxx xxxx"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        editable={!missingConfig}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button
        label="Send verification code"
        onPress={onSend}
        loading={loading}
        disabled={missingConfig || phone.trim().length < 10}
      />
    </Screen>
  );
}