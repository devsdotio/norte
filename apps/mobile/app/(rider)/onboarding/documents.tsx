import {
  KYC_PHOTO_MAX_EDGE_PX,
  KYC_CONSENT_VERSION,
  KycDocumentKind,
  KycDocumentReviewStatus,
  governmentIdTypeLabels,
  type GovernmentIdType,
  VehicleTier,
  kycDocumentKindHints,
  kycDocumentKindLabels,
  missingKycKinds,
  requiredKycKindsForTier,
  type KycDocumentKind as KycDocKind,
} from "@norte/shared";
import { useInterruptedCapture, withCapture } from "@/lib/capture-recovery";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";

import {
  AppScreen,
  BottomBar,
  Card,
  Checkbox,
  EmptyState,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatusPill,
  color,
  type IconName,
} from "@/components/kit";
import { onboardingHeader } from "@/features/rider/OnboardingHeader";
import { SideSwitchFooter } from "@/features/shared/SideSwitchRow";
import {
  useOnboardingDraft,
  useOnboardingNav,
} from "@/features/rider/onboarding-flow";
import { useAuth } from "@/lib/auth-context";
import { friendlyRiderKycError } from "@/lib/rider-errors";
import {
  captureKycPhoto,
  fetchKycDocuments,
  uploadKycDocument,
} from "@/lib/kyc-upload";
import { fetchRiderIdentity } from "@/lib/rider-identity";
import {
  fetchOwnRiderProfile,
  type RiderProfileRow,
} from "@/lib/rider-profile";
import { acceptKycConsent } from "@/lib/rider-vehicle";

const DOC_ICON: Record<KycDocKind, IconName> = {
  [KycDocumentKind.GovernmentId]: "id-card-outline",
  [KycDocumentKind.DriversLicenseFront]: "card-outline",
  [KycDocumentKind.DriversLicenseBack]: "card-outline",
  [KycDocumentKind.VehicleOr]: "document-text-outline",
  [KycDocumentKind.VehicleCr]: "document-text-outline",
  [KycDocumentKind.Selfie]: "happy-outline",
  [KycDocumentKind.VehiclePhoto]: "car-outline",
};

export default function RiderDocumentsScreen() {
  const { user } = useAuth();
  const draft = useOnboardingDraft();
  const nav = useOnboardingNav();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [uploaded, setUploaded] = useState<KycDocKind[]>([]);
  const [busyKind, setBusyKind] = useState<KycDocKind | null>(null);
  // Photos that couldn't be sent (no signal), to send again without taking them again.
  const [unsent, setUnsent] = useState<Partial<Record<KycDocKind, { uri: string; mimeType: string }>>>({});
  const [consent, setConsentState] = useState(draft.get().consent ?? false);
  const [error, setErrorText] = useState<string | null>(null);
  // A new object per error: the message is at the top, so the same one again is scrolled to as well.
  const [errorToken, setErrorToken] = useState<object | null>(null);
  const setError = useCallback((next: string | null) => {
    setErrorText(next);
    setErrorToken(next ? {} : null);
  }, []);
  // The ID photo must be the card chosen on the details screen.
  const [idType, setIdType] = useState<GovernmentIdType | null>(null);
  // The photo list depends on the tier: show nothing until the profile is in.
  const [loaded, setLoaded] = useState(false);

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
    // Consent already recorded stays ticked; otherwise keep what the rider ticked.
    setConsentState(
      nextProfile?.kycConsentAt != null || draft.get().consent === true,
    );
  }, [user, draft]);

  function setConsent(next: boolean) {
    setConsentState(next);
    draft.patch({ consent: next });
  }

  useEffect(() => {
    refresh()
      .catch((err: unknown) => {
        setError(
          friendlyRiderKycError(err instanceof Error ? err.message : null),
        );
      })
      .finally(() => setLoaded(true));
  }, [refresh, setError]);

  const tier = (profile?.vehicleTier ?? VehicleTier.MotoFleet) as VehicleTier;
  const required = requiredKycKindsForTier(tier);
  const missing = missingKycKinds(tier, uploaded);

  async function onPick(kind: KycDocKind) {
    if (!user) {
      setError("You've been signed out. Please sign in again.");
      return;
    }
    if (!consent) {
      setError(
        "Tick the consent box first — we can't store ID photos without it.",
      );
      return;
    }

    setError(null);
    const kept = unsent[kind];
    if (kept) {
      await savePhoto(kind, kept);
      return;
    }
    const picked = await withCapture(
      { key: "kyc:documents", route: "/(rider)/onboarding/documents", draft: { kind }, maxEdge: KYC_PHOTO_MAX_EDGE_PX },
      () => captureKycPhoto(kind),
    );

    if (!picked) {
      setError(
        "Camera permission denied or capture cancelled. Every photo must be taken now, in the app.",
      );
      return;
    }
    await savePhoto(kind, picked);
  }

  async function savePhoto(kind: KycDocKind, picked: { uri: string; mimeType: string }) {
    setBusyKind(kind);
    setUnsent((prev) => ({ ...prev, [kind]: picked }));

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
    if (!result.notSent) setUnsent((prev) => ({ ...prev, [kind]: undefined }));

    if (result.error) {
      setError(result.error);
      return;
    }
    await refresh();
  }

  // Android closed the app behind the camera: the photo it kept is saved now. Consent was ticked before the camera.
  useInterruptedCapture(loaded && user ? "kyc:documents" : null, ({ draft: saved, photo }) => {
    setConsent(true);
    if (photo) void savePhoto((saved as { kind: KycDocKind }).kind, photo);
  });

  const canContinue = missing.length === 0 && consent;
  const doneCount = required.length - missing.length;

  function onContinue() {
    // Every tier photographs its unit next (ADR-021).
    nav.goTo("Unit");
  }

  return (
    <AppScreen
      {...onboardingHeader({
        step: "Documents",
        title: "Verify it's you",
        onBack: () => nav.backFrom("Documents", tier),
      })}
      scrollToTopOn={errorToken}
      bottomBar={
        <BottomBar>
          <KitButton
            label={
              !loaded
                ? "Loading…"
                : missing.length > 0
                  ? `${missing.length} still needed`
                  : consent
                    ? "Continue to unit"
                    : "Tick the consent box"
            }
            icon={loaded && canContinue ? "arrow-forward" : undefined}
            onPress={onContinue}
            disabled={!loaded || !canContinue}
          />
        </BottomBar>
      }
    >
      {error ? <Notice>{error}</Notice> : null}

      <Section title="Consent" hint="Needed before any photo is taken.">
        <Card>
          <Checkbox checked={consent} onChange={setConsent}>
            I agree that Norte may collect my government ID, driver&apos;s
            license, OR/CR, a selfie and a photo of my unit, compare my selfie
            to my license, and keep these images for 12 months after my account
            is deactivated, to verify me and resolve disputes. (Consent v
            {KYC_CONSENT_VERSION})
          </Checkbox>
        </Card>
      </Section>

      {!loaded ? (
        <Card>
          <EmptyState
            icon="camera-outline"
            loading
            title="Loading your photo list…"
          />
        </Card>
      ) : (
        <Section
          title="Photos"
          hint="Taken with the in-app camera only — gallery uploads are blocked. Tap a row to capture or retake."
        >
          <Card flush>
            {required.map((kind, i) => {
              const done = uploaded.includes(kind);
              const loading = busyKind === kind;
              return (
                <ListRow
                  key={kind}
                  icon={done ? "checkmark-circle" : DOC_ICON[kind]}
                  iconTone="coral"
                  label={kycDocumentKindLabels[kind]}
                  detail={
                    kind === KycDocumentKind.GovernmentId && idType
                      ? `Your ${governmentIdTypeLabels[idType]} — the same card whose number you typed. Whole card in frame, number readable.`
                      : kycDocumentKindHints[kind]
                  }
                  divider={i < required.length - 1}
                  disabled={loading || busyKind != null}
                  onPress={() => void onPick(kind)}
                  right={
                    loading ? (
                      <ActivityIndicator color={color.blue} />
                    ) : unsent[kind] ? (
                      <StatusPill tone="coral" icon="cloud-upload-outline" label="Send again" />
                    ) : done ? (
                      <StatusPill tone="muted" label="Retake" />
                    ) : (
                      <StatusPill
                        tone="blue"
                        icon="camera"
                        label={
                          kind === KycDocumentKind.Selfie ? "Selfie" : "Capture"
                        }
                      />
                    )
                  }
                />
              );
            })}
          </Card>
        </Section>
      )}

      {loaded ? (
        <Notice tone="info">
          {`${doneCount} of ${required.length} captured. Next you'll photograph your unit; ops checks every photo before you can go online.`}
        </Notice>
      ) : null}
      <SideSwitchFooter />
    </AppScreen>
  );
}
