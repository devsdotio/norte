import {
  KycDocumentReviewStatus,
  KycStatus,
  VehicleTier,
  brandColors,
  kycDocumentKindLabels,
  missingKycKinds,
  missingVehicleFields,
} from "@norte/shared";
import { useRouter, type Href } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { Button, ErrorText, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { fetchKycDocuments, type RiderKycDocumentRow } from "@/lib/kyc-upload";
import { fetchOwnRiderProfile, type RiderProfileRow } from "@/lib/rider-profile";
import {
  fetchRiderVehicleDetails,
  submitRiderKyc,
  type RiderVehicleDetails,
} from "@/lib/rider-vehicle";

const reviewLabel: Record<KycDocumentReviewStatus, string> = {
  [KycDocumentReviewStatus.Pending]: "Waiting for review",
  [KycDocumentReviewStatus.Approved]: "Approved",
  [KycDocumentReviewStatus.Rejected]: "Needs a fix",
};

const reviewColor: Record<KycDocumentReviewStatus, string> = {
  [KycDocumentReviewStatus.Pending]: "#94A3B8",
  [KycDocumentReviewStatus.Approved]: brandColors.freshMint,
  [KycDocumentReviewStatus.Rejected]: "#FCA5A5",
};

function statusCopy(status: KycStatus | undefined): string {
  switch (status) {
    case KycStatus.Approved:
      return "Approved. You can go online and take jobs.";
    case KycStatus.Pending:
      return "Submitted. Ops is checking your documents and unit details.";
    case KycStatus.Resubmit:
      return "Some items need a fix. Replace the highlighted document, then submit again.";
    case KycStatus.Rejected:
      return "This application was rejected. Read the reasons below, fix them, and submit again — or contact support.";
    default:
      return "Not submitted yet. Finish your documents and unit details, then submit for review.";
  }
}

export default function RiderReviewScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [docs, setDocs] = useState<RiderKycDocumentRow[]>([]);
  const [vehicle, setVehicle] = useState<RiderVehicleDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user) return;
    const [nextProfile, nextDocs, nextVehicle] = await Promise.all([
      fetchOwnRiderProfile(user.id),
      fetchKycDocuments(user.id),
      fetchRiderVehicleDetails(user.id),
    ]);
    setProfile(nextProfile);
    setDocs(nextDocs);
    setVehicle(nextVehicle);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    refresh()
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not load your application.");
      })
      .finally(() => setLoading(false));
  }, [user, refresh]);

  if (loading) {
    return (
      <Screen>
        <Title>Review</Title>
        <ActivityIndicator color={brandColors.tropicalTeal} />
      </Screen>
    );
  }

  const tier = (profile?.vehicleTier ?? VehicleTier.MotoFleet) as VehicleTier;
  const status = profile?.kycStatus;
  const usableKinds = docs
    .filter((doc) => doc.reviewStatus !== KycDocumentReviewStatus.Rejected)
    .map((doc) => doc.kind);
  const missing = missingKycKinds(tier, usableKinds);
  const missingFields = missingVehicleFields(tier, vehicle);
  const hasConsent = profile?.kycConsentAt != null;
  const canSubmit =
    missing.length === 0 &&
    missingFields.length === 0 &&
    hasConsent &&
    status !== KycStatus.Pending &&
    status !== KycStatus.Approved;

  async function onSubmit() {
    setError(null);
    setSubmitting(true);
    const result = await submitRiderKyc();
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    await refresh();
  }

  return (
    <Screen>
      <Title>Review & submit</Title>
      <Subtitle>{statusCopy(status)}</Subtitle>

      {status === KycStatus.Approved ? (
        <Button
          label="Go to rider home"
          onPress={() => router.replace("/(rider)/home" as Href)}
        />
      ) : null}

      <View style={styles.block}>
        <Text style={styles.blockTitle}>Documents</Text>
        {docs.length === 0 ? (
          <Text style={styles.muted}>No documents uploaded yet.</Text>
        ) : (
          docs.map((doc) => (
            <View key={doc.kind} style={styles.row}>
              <Text style={styles.rowLabel}>{kycDocumentKindLabels[doc.kind]}</Text>
              <Text style={[styles.rowValue, { color: reviewColor[doc.reviewStatus] }]}>
                {reviewLabel[doc.reviewStatus]}
              </Text>
              {doc.reviewNote ? (
                <Text style={styles.rejectNote}>{doc.reviewNote}</Text>
              ) : null}
            </View>
          ))
        )}
        {missing.length > 0 ? (
          <Text style={styles.warn}>
            Missing: {missing.map((kind) => kycDocumentKindLabels[kind]).join(", ")}
          </Text>
        ) : null}
        <View style={{ marginTop: 8 }}>
          <Button
            label="Update documents"
            variant="ghost"
            onPress={() => router.replace("/(rider)/onboarding/documents" as Href)}
          />
        </View>
      </View>

      {tier !== VehicleTier.MicroMobility ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>Unit</Text>
          {vehicle?.plateNumber ? (
            <Text style={styles.muted}>
              {[vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(" · ")}
              {"\n"}Plate {vehicle.plateNumber} · OR {vehicle.orNumber ?? "—"} · CR{" "}
              {vehicle.crNumber ?? "—"}
              {"\n"}License {vehicle.licenseNumber ?? "—"} · exp {vehicle.licenseExpiry ?? "—"}
            </Text>
          ) : (
            <Text style={styles.warn}>No unit details saved yet.</Text>
          )}
          {missingFields.length > 0 ? (
            <Text style={styles.warn}>Missing: {missingFields.join(", ")}</Text>
          ) : null}
          <View style={{ marginTop: 8 }}>
            <Button
              label="Update unit details"
              variant="ghost"
              onPress={() => router.replace("/(rider)/onboarding/vehicle" as Href)}
            />
          </View>
        </View>
      ) : null}

      {!hasConsent ? (
        <Text style={styles.warn}>
          Consent is missing — upload a document again so we can record it.
        </Text>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}

      {status !== KycStatus.Approved ? (
        <Button
          label={
            status === KycStatus.Pending
              ? "Waiting for ops review"
              : canSubmit
                ? "Submit for review"
                : "Complete every item first"
          }
          onPress={() => void onSubmit()}
          loading={submitting}
          disabled={!canSubmit}
        />
      ) : null}

      <Button label="Back to home" variant="ghost" onPress={() => router.replace("/(rider)/home" as Href)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: {
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    backgroundColor: "#1E293B",
  },
  blockTitle: { color: brandColors.white, fontSize: 16, fontWeight: "600", marginBottom: 8 },
  row: { marginBottom: 8 },
  rowLabel: { color: "#E2E8F0", fontSize: 14 },
  rowValue: { fontSize: 13, marginTop: 2 },
  rejectNote: { color: "#FCA5A5", fontSize: 12, marginTop: 2 },
  muted: { color: "#94A3B8", fontSize: 13, lineHeight: 19 },
  warn: { color: "#FCD34D", fontSize: 12, marginTop: 6 },
});
