import {
  KycDocumentKind,
  PHASE1_REQUIRED_KYC_DOCUMENTS,
  brandColors,
  kycDocumentKindLabels,
  type KycDocumentKind as KycDocKind,
} from "@norte/shared";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, ErrorText, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import {
  fetchUploadedKycKinds,
  hasRequiredKycDocuments,
  pickKycImage,
  uploadKycDocument,
} from "@/lib/kyc-upload";

export default function RiderDocumentsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [uploaded, setUploaded] = useState<KycDocKind[]>([]);
  const [busyKind, setBusyKind] = useState<KycDocKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user) return;
    const kinds = await fetchUploadedKycKinds(user.id);
    setUploaded(kinds);
  }, [user]);

  useEffect(() => {
    refresh().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Could not load uploads");
    });
  }, [refresh]);

  async function onPick(kind: KycDocKind) {
    if (!user) {
      setError("Session expired — sign in again.");
      return;
    }
    setError(null);
    const picked = await pickKycImage();
    if (!picked) {
      setError("Photo access denied or no image selected.");
      return;
    }

    setBusyKind(kind);
    const result = await uploadKycDocument({
      riderId: user.id,
      kind,
      fileUri: picked.uri,
      mimeType: picked.mimeType,
    });
    setBusyKind(null);

    if (result.error) {
      setError(result.error);
      return;
    }
    await refresh();
  }

  const complete = hasRequiredKycDocuments(uploaded);

  return (
    <Screen>
      <Title>KYC documents</Title>
      <Subtitle>
        Upload clear photos of your ID and license. Ops reviews these in web-admin before you can take
        jobs (F1.4).
      </Subtitle>

      <View style={styles.list}>
        {PHASE1_REQUIRED_KYC_DOCUMENTS.map((kind) => {
          const done = uploaded.includes(kind);
          const loading = busyKind === kind;
          return (
            <Pressable
              key={kind}
              accessibilityRole="button"
              onPress={() => onPick(kind)}
              disabled={loading}
              style={[styles.card, done && styles.cardDone]}
            >
              <Text style={styles.cardTitle}>{kycDocumentKindLabels[kind]}</Text>
              <Text style={styles.cardStatus}>
                {loading ? "Uploading…" : done ? "Uploaded · tap to replace" : "Tap to choose photo"}
              </Text>
            </Pressable>
          );
        })}

        <Pressable
          accessibilityRole="button"
          onPress={() => onPick(KycDocumentKind.VehicleRegistration)}
          disabled={busyKind === KycDocumentKind.VehicleRegistration}
          style={styles.card}
        >
          <Text style={styles.cardTitle}>{kycDocumentKindLabels[KycDocumentKind.VehicleRegistration]}</Text>
          <Text style={styles.cardHint}>Optional for pilot</Text>
          <Text style={styles.cardStatus}>
            {uploaded.includes(KycDocumentKind.VehicleRegistration)
              ? "Uploaded · tap to replace"
              : "Tap to add"}
          </Text>
        </Pressable>
      </View>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button
        label={complete ? "Continue to rider home" : "Upload required docs first"}
        onPress={() => router.replace("/(rider)/home")}
        disabled={!complete}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10, marginBottom: 12 },
  card: {
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 12,
    padding: 14,
    backgroundColor: "#1E293B",
  },
  cardDone: {
    borderColor: brandColors.tropicalTeal,
  },
  cardTitle: { color: brandColors.white, fontSize: 16, fontWeight: "600" },
  cardHint: { color: "#64748B", fontSize: 12, marginTop: 4 },
  cardStatus: { color: "#94A3B8", marginTop: 8, fontSize: 14 },
});