import {
  KYC_CONSENT_VERSION,
  KycDocumentKind,
  KycDocumentReviewStatus,
  governmentIdTypeLabels,
  type GovernmentIdType,
  VehicleTier,
  brandColors,
  kycDocumentKindHints,
  kycDocumentKindLabels,
  missingKycKinds,
  requiredKycKindsForTier,
  type KycDocumentKind as KycDocKind,
} from "@norte/shared";
import { useRouter, type Href } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, ErrorText, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { captureKycPhoto, fetchKycDocuments, uploadKycDocument } from "@/lib/kyc-upload";
import { acceptKycConsent } from "@/lib/rider-vehicle";
import { fetchRiderIdentity } from "@/lib/rider-identity";
import { fetchOwnRiderProfile, type RiderProfileRow } from "@/lib/rider-profile";

export default function RiderDocumentsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [uploaded, setUploaded] = useState<KycDocKind[]>([]);
  const [busyKind, setBusyKind] = useState<KycDocKind | null>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The ID photo must be the card chosen on the details screen.
  const [idType, setIdType] = useState<GovernmentIdType | null>(null);

  const refresh = useCallback(async () => {
    if (!user) return;
    const [nextProfile, docs, identity] = await Promise.all([
      fetchOwnRiderProfile(user.id),
      fetchKycDocuments(user.id),
      fetchRiderIdentity(user.id),
    ]);
    setIdType(identity?.governmentIdType ?? null);
    setProfile(nextProfile);
    // A rejected photo counts as missing until it is retaken.
    setUploaded(
      docs
        .filter((doc) => doc.reviewStatus !== KycDocumentReviewStatus.Rejected)
        .map((doc) => doc.kind),
    );
    setConsent(nextProfile?.kycConsentAt != null);
  }, [user]);

  useEffect(() => {
    refresh().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Could not load uploads");
    });
  }, [refresh]);

  const tier = (profile?.vehicleTier ?? VehicleTier.MotoFleet) as VehicleTier;
  const required = requiredKycKindsForTier(tier);
  const missing = missingKycKinds(tier, uploaded);

  async function onPick(kind: KycDocKind) {
    if (!user) {
      setError("Session expired — sign in again.");
      return;
    }
    if (!consent) {
      setError("Tick the consent box first — we cannot store ID photos without it.");
      return;
    }

    setError(null);
    const picked = await captureKycPhoto(kind);

    if (!picked) {
      setError("Camera permission denied or capture cancelled. Every photo must be taken now, in the app.");
      return;
    }

    setBusyKind(kind);

    if (!profile?.kycConsentAt) {
      const consentResult = await acceptKycConsent();
      if (consentResult.error) {
        setBusyKind(null);
        setError(consentResult.error);
        return;
      }
    }

    const result = await uploadKycDocument({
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

  const canContinue = missing.length === 0 && consent;

  function onContinue() {
    if (tier === VehicleTier.MicroMobility) {
      router.replace("/(rider)/onboarding/review" as Href);
      return;
    }
    router.replace("/(rider)/onboarding/vehicle" as Href);
  }

  return (
    <Screen>
      <Title>Verification documents</Title>
      <Subtitle>
        Customers only see verified riders, so ops checks every document against your unit. Every
        photo is taken with the camera inside the app — gallery uploads are blocked for all of them.
      </Subtitle>

      <View style={styles.list}>
        {required.map((kind) => {
          const done = uploaded.includes(kind);
          const loading = busyKind === kind;
          const isSelfie = kind === KycDocumentKind.Selfie;
          return (
            <Pressable
              key={kind}
              accessibilityRole="button"
              onPress={() => onPick(kind)}
              disabled={loading}
              style={[styles.card, done && styles.cardDone]}
            >
              <Text style={styles.cardTitle}>{kycDocumentKindLabels[kind]}</Text>
              <Text style={styles.cardHint}>
                {kind === KycDocumentKind.GovernmentId && idType
                  ? `Your ${governmentIdTypeLabels[idType]} — the same card whose number you typed. Whole card in frame, number readable.`
                  : kycDocumentKindHints[kind]}
              </Text>
              <Text style={styles.cardStatus}>
                {loading
                  ? "Uploading…"
                  : done
                    ? isSelfie
                      ? "Selfie captured · tap to retake"
                      : "Captured · tap to retake"
                    : isSelfie
                      ? "Tap to take selfie"
                      : "Tap to take photo"}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: consent }}
        onPress={() => setConsent((value) => !value)}
        style={styles.consentRow}
      >
        <View style={[styles.checkbox, consent && styles.checkboxOn]}>
          {consent ? <Text style={styles.checkboxMark}>✓</Text> : null}
        </View>
        <Text style={styles.consentText}>
          I agree that Norte may collect my government ID, driver&apos;s license, OR/CR and a
          selfie, compare my selfie to my license, and keep these images for 12 months after my
          account is deactivated, to verify me and resolve disputes. (Consent v{KYC_CONSENT_VERSION})
        </Text>
      </Pressable>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <Button
        label={
          missing.length === 0
            ? "Continue"
            : `Still needed: ${missing.length} document${missing.length === 1 ? "" : "s"}`
        }
        onPress={onContinue}
        disabled={!canContinue}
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
    borderColor: brandColors.voltLime,
  },
  cardTitle: { color: brandColors.white, fontSize: 16, fontWeight: "600" },
  cardHint: { color: "#94A3B8", fontSize: 12, marginTop: 4 },
  cardStatus: { color: "#E2E8F0", marginTop: 8, fontSize: 14 },
  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 12 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#64748B",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: brandColors.voltLime, borderColor: brandColors.voltLime },
  checkboxMark: { color: brandColors.midnightInk, fontWeight: "700", fontSize: 14 },
  consentText: { color: "#94A3B8", fontSize: 12, lineHeight: 17, flex: 1 },
});
