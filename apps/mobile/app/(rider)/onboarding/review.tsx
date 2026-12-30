import {
  KycDocumentReviewStatus,
  KycStatus,
  VehicleTier,
  canEditKyc,
  kycDocumentKindLabels,
  kycVehicleFieldLabels,
  UNIT_PHOTO_KIND,
  missingKycKinds,
  governmentIdTypeLabels,
  isAdverseKycEvent,
  kycEventTitle,
  missingVehicleFields,
  requiredKycKindsForTier,
  type RiderIdentityInput,
} from "@norte/shared";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppScreen,
  BottomBar,
  Card,
  Dialog,
  EmptyState,
  formatLongDate,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatusPill,
  SummaryRow,
  color,
  space,
  type,
} from "@/components/kit";
import { onboardingHeader } from "@/features/rider/OnboardingHeader";
import { ContactNorte } from "@/features/shared/ContactNorte";
import { SideSwitchFooter } from "@/features/shared/SideSwitchRow";
import { useOnboardingNav } from "@/features/rider/onboarding-flow";
import { TIER } from "@/features/shared/tiers";
import { friendlyRiderKycError } from "@/lib/rider-errors";
import { useAuth } from "@/lib/auth-context";
import { simulateOpsApproval } from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";
import { fetchKycDocuments, type RiderKycDocumentRow } from "@/lib/kyc-upload";
import { fetchRiderKycEvents, type RiderKycEvent } from "@/lib/rider-events";
import { fetchRiderIdentity } from "@/lib/rider-identity";
import {
  fetchOwnRiderProfile,
  type RiderProfileRow,
} from "@/lib/rider-profile";
import {
  fetchRiderVehicleDetails,
  submitRiderKyc,
  type RiderVehicleDetails,
} from "@/lib/rider-vehicle";

const REVIEW_PILL: Record<
  KycDocumentReviewStatus,
  { label: string; tone: "muted" | "blue" | "danger" }
> = {
  [KycDocumentReviewStatus.Pending]: { label: "In review", tone: "muted" },
  [KycDocumentReviewStatus.Approved]: { label: "Approved", tone: "blue" },
  [KycDocumentReviewStatus.Rejected]: { label: "Needs a fix", tone: "danger" },
};

const DOC_ORDER = [...requiredKycKindsForTier(VehicleTier.MotoFleet), UNIT_PHOTO_KIND];

const READY_PILL = { label: "Ready", tone: "muted" as const };

function statusTitle(status: KycStatus | undefined): string {
  switch (status) {
    case KycStatus.Approved:
      return "You're verified";
    case KycStatus.Pending:
      return "Under review";
    case KycStatus.Resubmit:
      return "A few fixes needed";
    case KycStatus.Rejected:
      return "Application rejected";
    case KycStatus.Suspended:
      return "Account suspended";
    default:
      return "Review & submit";
  }
}

function statusCopy(status: KycStatus | undefined): string {
  switch (status) {
    case KycStatus.Approved:
      return "You can go online and take jobs.";
    case KycStatus.Pending:
      return "Ops is checking your documents and unit details. We'll update this screen when they're done.";
    case KycStatus.Resubmit:
      return "Replace the documents marked below, then submit again.";
    case KycStatus.Rejected:
      return "This application was rejected. Read the reason below, fix it, and submit again.";
    case KycStatus.Suspended:
      return "Your rider account is suspended. Contact Norte support.";
    default:
      return "Check everything below, then submit for review.";
  }
}

export default function RiderReviewScreen() {
  const router = useRouter();
  const nav = useOnboardingNav();
  const { user } = useAuth();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [docs, setDocs] = useState<RiderKycDocumentRow[]>([]);
  const [vehicle, setVehicle] = useState<RiderVehicleDetails | null>(null);
  const [identity, setIdentity] = useState<RiderIdentityInput | null>(null);
  const [events, setEvents] = useState<RiderKycEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Shown once, right after a successful submit.
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user) return;
    const [nextProfile, nextDocs, nextVehicle, nextIdentity, nextEvents] =
      await Promise.all([
        fetchOwnRiderProfile(user.id),
        fetchKycDocuments(user.id),
        fetchRiderVehicleDetails(user.id),
        fetchRiderIdentity(user.id),
        // History is a nice-to-have: an error here must not hide the application.
        fetchRiderKycEvents(user.id).catch(() => [] as RiderKycEvent[]),
      ]);
    setProfile(nextProfile);
    // The order they were asked for, not newest first.
    setDocs([...nextDocs].sort((a, b) => DOC_ORDER.indexOf(a.kind) - DOC_ORDER.indexOf(b.kind)));
    setVehicle(nextVehicle);
    setIdentity(nextIdentity);
    setEvents(nextEvents);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    refresh()
      .catch((err: unknown) => {
        setError(
          friendlyRiderKycError(err instanceof Error ? err.message : null),
        );
      })
      .finally(() => setLoading(false));
  }, [user, refresh]);

  async function onPullRefresh() {
    setRefreshing(true);
    await refresh().catch((err: unknown) => {
      setError(
        friendlyRiderKycError(err instanceof Error ? err.message : null),
      );
    });
    setRefreshing(false);
  }

  const tier = (profile?.vehicleTier ?? VehicleTier.MotoFleet) as VehicleTier;
  const status = profile?.kycStatus;
  const usableKinds = docs
    .filter((doc) => doc.reviewStatus !== KycDocumentReviewStatus.Rejected)
    .map((doc) => doc.kind);
  const missing = missingKycKinds(tier, usableKinds);
  const hasUnitPhoto = usableKinds.includes(UNIT_PHOTO_KIND);
  const missingFields = missingVehicleFields(tier, vehicle);
  const hasConsent = profile?.kycConsentAt != null;
  const approved = status === KycStatus.Approved;
  const pending = status === KycStatus.Pending;
  const editable = status != null && canEditKyc(status);
  const canSubmit =
    missing.length === 0 &&
    hasUnitPhoto &&
    missingFields.length === 0 &&
    hasConsent &&
    identity != null &&
    editable;

  async function onSubmit() {
    setError(null);
    setSubmitting(true);
    const result = await submitRiderKyc();
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    await refresh().catch(() => undefined);
    setJustSubmitted(true);
  }

  const goHome = () => router.replace("/(rider)/(tabs)/home");

  const header = onboardingHeader({
    step: "Review",
    title: loading ? "Review & submit" : statusTitle(status),
    onBack:
      !loading && editable ? () => nav.backFrom("Review", tier) : undefined,
    children: loading ? null : (
      <Text style={styles.headerCopy}>{statusCopy(status)}</Text>
    ),
  });

  if (loading) {
    return (
      <AppScreen {...header}>
        <Card>
          <EmptyState
            icon="document-text-outline"
            loading
            title="Loading your application…"
          />
        </Card>
      </AppScreen>
    );
  }

  return (
    <AppScreen
      {...header}
      refreshing={refreshing}
      onRefresh={() => void onPullRefresh()}
      bottomBar={
        <BottomBar>
          {approved ? (
            <KitButton
              label="Go to rider home"
              icon="arrow-forward"
              onPress={goHome}
            />
          ) : pending ? (
            // Pull-to-refresh is easy to miss (and absent on web): offer an explicit check.
            <KitButton
              label="Check review status"
              icon="refresh"
              onPress={() => void onPullRefresh()}
              loading={refreshing}
            />
          ) : (
            <KitButton
              label={
                canSubmit ? "Submit for review" : "Complete every item first"
              }
              icon={canSubmit ? "paper-plane-outline" : undefined}
              onPress={() => void onSubmit()}
              loading={submitting}
              disabled={!canSubmit}
            />
          )}
        </BottomBar>
      }
    >
      {error ? <Notice>{error}</Notice> : null}
      {approved ? <NorteArt name="verified" size={180} label="" style={{ alignSelf: "center" }} /> : null}
      {status === KycStatus.Suspended || status === KycStatus.Rejected ? <ContactNorte /> : null}
      {editable && !hasConsent ? (
        <Notice>
          Consent is missing — retake any document so we can record it.
        </Notice>
      ) : null}

      {profile?.kycStatusNote ? (
        <Section title="Reason from ops">
          <Notice>{profile.kycStatusNote}</Notice>
        </Section>
      ) : null}

      <Section
        title="Your details"
        action={
          editable
            ? { label: "Update", onPress: () => nav.editStep("Profile") }
            : undefined
        }
      >
        <Card>
          {identity ? (
            <>
              <Text style={styles.unitTitle}>
                {[identity.firstName, identity.middleName, identity.lastName]
                  .filter(Boolean)
                  .join(" ")}
              </Text>
              <SummaryRow
                label="Born"
                value={formatLongDate(identity.birthdate) ?? identity.birthdate}
              />
              <SummaryRow
                label={
                  identity.governmentIdType
                    ? governmentIdTypeLabels[identity.governmentIdType]
                    : "ID"
                }
                value={identity.governmentIdNumber}
              />
              <SummaryRow
                label="Vehicle"
                value={`Tier ${tier} · ${TIER[tier]?.label ?? ""}`}
              />
            </>
          ) : (
            <EmptyState
              icon="person-outline"
              title="No details yet"
              body="Add your name, birthdate and ID number."
            />
          )}
        </Card>
        {editable ? (
          <View style={{ marginTop: space.sm }}>
            <KitButton
              variant="quiet"
              icon="bicycle-outline"
              label="Change vehicle tier"
              onPress={() => nav.editStep("Vehicle")}
            />
          </View>
        ) : null}
      </Section>

      <Section
        title="Documents"
        action={
          editable
            ? { label: "Update", onPress: () => nav.editStep("Documents") }
            : undefined
        }
      >
        <Card flush>
          {docs.length === 0 ? (
            <EmptyState
              icon="camera-outline"
              title="No documents yet"
              body="Capture your documents to continue."
            />
          ) : (
            docs.map((doc, i) => {
              // Nothing is with ops until the rider submits: a captured photo
              // that no one has looked at yet is "Ready", not "In review".
              const pill =
                editable && doc.reviewStatus === KycDocumentReviewStatus.Pending
                  ? READY_PILL
                  : REVIEW_PILL[doc.reviewStatus];
              return (
                <ListRow
                  key={doc.kind}
                  label={kycDocumentKindLabels[doc.kind]}
                  detail={doc.reviewNote ?? undefined}
                  danger={doc.reviewStatus === KycDocumentReviewStatus.Rejected}
                  divider={i < docs.length - 1}
                  right={<StatusPill tone={pill.tone} label={pill.label} />}
                />
              );
            })
          )}
        </Card>
        {missing.length > 0 ? (
          <View style={{ marginTop: space.md }}>
            <Notice>{`Missing: ${missing.map((kind) => kycDocumentKindLabels[kind]).join(", ")}`}</Notice>
          </View>
        ) : null}
      </Section>

      {/* Every tier has a Unit step: the unit photo, plus details for tiers 2–4. */}
      <Section
        title="Unit"
        action={
          editable
            ? { label: "Update", onPress: () => nav.editStep("Unit") }
            : undefined
        }
      >
        <Card>
          {tier === VehicleTier.MicroMobility ? (
            <Text style={styles.unitTitle}>
              {hasUnitPhoto ? "Unit photo taken" : "Unit photo needed"}
            </Text>
          ) : vehicle?.plateNumber ? (
            <>
              <Text style={styles.unitTitle}>{vehicle.plateNumber}</Text>
              <SummaryRow
                label="OR / CR"
                value={`${vehicle.orNumber ?? "—"} / ${vehicle.crNumber ?? "—"}`}
              />
              <SummaryRow
                label="License"
                value={vehicle.licenseNumber ?? "—"}
              />
              <SummaryRow
                label="Expires"
                value={formatLongDate(vehicle.licenseExpiry ?? "") ?? "—"}
              />
            </>
          ) : (
            <EmptyState
              icon="car-outline"
              title="No unit details yet"
              body="Take a unit photo and add your plate, OR/CR and license."
            />
          )}
        </Card>
        {missingFields.length > 0 || !hasUnitPhoto ? (
          <View style={{ marginTop: space.md }}>
            <Notice>{`Missing: ${[
              ...(hasUnitPhoto ? [] : [kycDocumentKindLabels[UNIT_PHOTO_KIND]]),
              ...missingFields.map((f) => kycVehicleFieldLabels[f]),
            ].join(", ")}`}</Notice>
          </View>
        ) : null}
      </Section>

      {events.length > 0 ? (
        <Section
          title="History"
          hint="Every decision on your application, newest first."
        >
          <Card flush>
            {events.map((item, i) => {
              const adverse = isAdverseKycEvent(item.event);
              return (
                <ListRow
                  key={item.id}
                  icon={
                    adverse
                      ? "alert-circle-outline"
                      : "checkmark-circle-outline"
                  }
                  label={kycEventTitle(item.event, item.documentKind)}
                  detail={[formatEventTime(item.createdAt), item.note]
                    .filter(Boolean)
                    .join(" · ")}
                  danger={adverse}
                  divider={i < events.length - 1}
                />
              );
            })}
          </Card>
        </Section>
      ) : null}

      {PROTOTYPE_MODE && pending ? (
        // Prototype only: there is no ops team on the fake backend.
        <KitButton
          variant="quiet"
          icon="construct-outline"
          label="Prototype: simulate ops approval"
          onPress={() => {
            simulateOpsApproval();
            void onPullRefresh();
          }}
        />
      ) : null}

      <SideSwitchFooter />

      <Dialog
        visible={justSubmitted}
        icon="hourglass-outline"
        title="Application pending review"
        body="We've sent your details, documents and unit photo to Norte ops. Your status shows on this screen, and you can't change your application while it's in review. Rider home opens once you're approved."
        onDismiss={() => setJustSubmitted(false)}
        actions={
          <>
            <KitButton label="See my status" onPress={() => setJustSubmitted(false)} />
          </>
        }
      />
    </AppScreen>
  );
}

function formatEventTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

const styles = StyleSheet.create({
  headerCopy: {
    ...type.caption,
    fontSize: 14,
    lineHeight: 20,
    // White on the Electric Blue header (the graphite grey is ~2.5:1 there).
    color: color.white,
  },
  unitTitle: {
    ...type.label,
    color: color.text,
    marginBottom: space.xs,
  },
});
