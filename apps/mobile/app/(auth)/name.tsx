import {
  CUSTOMER_NAME_MAX_CHARS,
  brandColors,
  graphiteColors,
  validateCustomerName,
} from "@norte/shared";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, View } from "react-native";

import { AuthShell, STEP_COMPLETE_MS, authStepsFor } from "@/components/auth-shell";
import { font, Icon } from "@/components/kit";
import { Button, ErrorText, Field, FieldLabel } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { completeCustomerProfile, profileGate } from "@/lib/customer-profile";
import { haptics } from "@/lib/haptics";
import { useSide } from "@/lib/side-context";
import { useSignUpBack } from "@/lib/use-sign-up-back";
import { useAdvance } from "@/lib/use-advance";

/**
 * Customer name and privacy consent (F1.2). Sign-up step 3 by default: the
 * name field shows only when the account has no name yet (a named rider
 * account only ticks the consent box). `?edit=1` opens it from Account to
 * change the name: no tracker, no consent box, Back returns.
 */
export default function NameScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ edit?: string }>();
  const editing = params.edit === "1";
  const { profile, profileLoading, profileError, refreshProfile } = useAuth();
  const { advance, stuck } = useAdvance("/(auth)/name");
  const { side } = useSide();
  useSignUpBack(!editing);

  const [name, setName] = useState(editing ? (profile?.displayName ?? "") : "");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [completing, setCompleting] = useState(false);
  // Show the name rule once the person has left the field.
  const [nameTouched, setNameTouched] = useState(false);
  const [retrying, setRetrying] = useState(false);
  // What to ask is decided once the profile is known, and kept: saving
  // refreshes the profile, and the form must not change under the
  // completion animation.
  const [step, setStep] = useState<{ name: boolean; consent: boolean } | null>(null);

  const gate = profileGate({ loading: profileLoading, profile });

  useEffect(() => {
    // Only a profile that was read decides the step; an unread one offers a retry.
    if (step || gate.kind !== "step") return;
    setStep({ name: gate.name, consent: gate.consent });
  }, [step, gate]);

  // Saved but the account didn't refresh: let them press Continue again.
  useEffect(() => {
    if (stuck) setCompleting(false);
  }, [stuck]);

  // The name and consent belong to the ordering side; on the rider side, the entry decides.
  if (side === "rider") return <Redirect href="/" />;

  const waiting = !editing && !step;
  const unreadable = waiting && gate.kind === "unknown";
  const askName = editing || (step?.name ?? true);
  const askConsent = !editing;
  const checked = validateCustomerName(name);
  const nameError = askName && nameTouched && !checked.ok ? checked.error : null;

  async function onRetry() {
    setRetrying(true);
    await refreshProfile();
    setRetrying(false);
  }

  function leave() {
    if (router.canGoBack()) router.back();
    else router.replace("/(customer)/(tabs)/account");
  }

  async function onContinue() {
    if (completing || saving) return;
    // Say what's missing: the name under its field, the consent above the button.
    setNameTouched(true);
    const needsConsent = askConsent && !agreed;
    if ((askName && !checked.ok) || needsConsent) {
      setError(needsConsent ? "Tick the box to agree to the privacy notice." : null);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      // Only send a name when one was asked for: a rider's name is locked to
      // their verified identity, so a consent-only save keeps it (null).
      await completeCustomerProfile({ displayName: askName && checked.ok ? checked.name : null });
    } catch (e) {
      setSaving(false);
      haptics.error();
      setError(e instanceof Error ? e.message : "Couldn't save your name. Try again.");
      return;
    }
    haptics.success();
    Keyboard.dismiss();
    if (editing) {
      await refreshProfile();
      setSaving(false);
      leave();
      return;
    }
    setCompleting(true);
    await Promise.all([
      refreshProfile(),
      new Promise((resolve) => setTimeout(resolve, STEP_COMPLETE_MS)),
    ]);
    setSaving(false);
    // Place step or Home, by the app's one entry rule (the saved place is already loaded).
    advance();
  }

  const nameLength = name.trim().length;
  const progress = askName
    ? Math.min(nameLength / 2, 1) * (askConsent ? 0.5 : 1) + (askConsent && agreed ? 0.5 : 0)
    : agreed
      ? 1
      : 0;

  return (
    <AuthShell
      form
      completing={completing}
      progress={progress}
      heroBack={editing ? { label: "Account", onPress: leave } : undefined}
      tag="Shop and Delivery in Bogo City."
      headline={editing ? "Change your\nname" : askName ? "What should\nwe call you?" : "One more\nthing."}
      steps={editing ? undefined : authStepsFor("customer")}
      step={2}
      title={askName ? "Your name" : "Privacy notice"}
      subtitle={
        askName
          ? "Use the name you answer to at the door."
          : "Read how Norte uses your details, then tick the box to continue."
      }
      footer={
        <>
          {error || stuck ? <ErrorText>{(error ?? stuck) as string}</ErrorText> : null}
          <Button
            label={editing ? "Save changes" : "Continue"}
            icon={editing ? "checkmark" : "arrow-forward"}
            onPress={() => void onContinue()}
            loading={saving}
            disabled={waiting}
          />
        </>
      }
    >
      {unreadable ? (
        <View style={styles.retry}>
          <ErrorText>{profileError ?? "We couldn't load your account. Check your internet and try again."}</ErrorText>
          <Button
            label="Try again"
            icon="refresh"
            variant="ghost"
            onPress={() => void onRetry()}
            loading={retrying}
          />
        </View>
      ) : waiting ? (
        <View style={styles.loading}>
          <ActivityIndicator color={brandColors.sunsetCoral} />
        </View>
      ) : (
        <>
          {askName ? (
            <>
              <FieldLabel hint="Riders see this when they deliver to you.">Name</FieldLabel>
              <Field
                icon="person-outline"
                value={name}
                onChangeText={(v) => {
                  setName(v);
                  if (error) setError(null);
                }}
                placeholder="e.g. Maria Santos"
                accessibilityLabel="Name"
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                maxLength={CUSTOMER_NAME_MAX_CHARS}
                invalid={!!nameError}
                returnKeyType="done"
                onBlur={() => setNameTouched(true)}
                onSubmitEditing={() => {
                  setNameTouched(true);
                  Keyboard.dismiss();
                }}
              />
              {nameError ? <ErrorText>{nameError}</ErrorText> : null}
            </>
          ) : null}

          {askConsent ? (
            <View style={styles.consent}>
              <ConsentBox
                checked={agreed}
                onChange={(next) => {
                  setAgreed(next);
                  if (error) setError(null);
                }}
              />
              <Pressable
                accessibilityRole="link"
                accessibilityHint="Opens the privacy notice."
                onPress={() => router.push("/privacy")}
                hitSlop={8}
                style={styles.link}
              >
                <Icon name="document-text-outline" size={16} color={brandColors.sunsetCoral} />
                <Text style={styles.linkText}>Read the privacy notice</Text>
              </Pressable>
            </View>
          ) : null}
        </>
      )}
    </AuthShell>
  );
}

/** Tick box on graphite; Electric Blue when ticked (selection colour). */
function ConsentBox({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  const label = "I agree to the Norte privacy notice";
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [styles.check, pressed && styles.checkPressed]}
    >
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked ? <Icon name="checkmark" size={16} color={brandColors.white} /> : null}
      </View>
      <Text style={styles.checkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  retry: {
    marginBottom: 12,
    gap: 8,
  },
  loading: {
    minHeight: 96,
    alignItems: "center",
    justifyContent: "center",
  },
  consent: {
    marginTop: 4,
    marginBottom: 12,
    gap: 8,
  },
  check: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: graphiteColors.border,
    backgroundColor: graphiteColors.raised,
  },
  checkPressed: {
    borderColor: graphiteColors.textMuted,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: graphiteColors.textMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: {
    backgroundColor: brandColors.electricBlue,
    borderColor: brandColors.electricBlue,
  },
  checkText: {
    flex: 1,
    fontFamily: font.semibold,
    fontSize: 15,
    lineHeight: 21,
    color: brandColors.white,
  },
  link: {
    alignSelf: "flex-start",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  linkText: {
    fontSize: 15,
    fontFamily: font.semibold,
    color: brandColors.sunsetCoral,
  },
});
