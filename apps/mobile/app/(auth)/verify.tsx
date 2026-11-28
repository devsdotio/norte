import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { maskPhoneE164 } from "@/lib/phone";
import { getAppFlavor } from "@/lib/flavor";

export default function VerifyScreen() {
  const router = useRouter();
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { verifyPhoneOtp } = useAuth();
  const flavor = getAppFlavor();

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onVerify() {
    if (!phone) {
      setError("Missing phone — go back and request a new code.");
      return;
    }
    setError(null);
    setLoading(true);
    const result = await verifyPhoneOtp(phone, code);
    setLoading(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    router.replace(flavor === "rider" ? "/(rider)/gate" : "/(customer)/(tabs)");
  }

  return (
    <Screen>
      <Title>Enter OTP</Title>
      <Subtitle>
        We sent a code to {phone ? maskPhoneE164(phone) : "your phone"}. Supabase phone auth (F1.1).
      </Subtitle>

      <Field
        value={code}
        onChangeText={setCode}
        placeholder="6-digit code"
        keyboardType="number-pad"
        maxLength={8}
        autoComplete="sms-otp"
      />
      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button
        label="Verify & continue"
        onPress={onVerify}
        loading={loading}
        disabled={code.trim().length < 4}
      />

      <Button label="Back" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}