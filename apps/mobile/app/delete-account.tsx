import {
  ACCOUNT_DELETION_CONFIRM_WORD,
  ACCOUNT_DELETION_RIDER_SUMMARY,
  ACCOUNT_DELETION_SUMMARY,
  isAccountDeletionConfirmed,
} from "@norte/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { AppHeader, AppScreen, Card, KitButton, Notice, Section, TextField, color, space, type } from "@/components/kit";
import { ContactNorte } from "@/features/shared/ContactNorte";
import { deleteAccount } from "@/lib/account-deletion";
import { useAuth } from "@/lib/auth-context";

/**
 * Delete account (F1.15, ADR-054), opened from Account on either side. Deletion is immediate: the person reads
 * what happens, types DELETE, and the delete-account function anonymises the account and ends the login. A refusal
 * (an order or job in progress, credit left…) says what to clear first; nothing changed.
 */
export default function DeleteAccountScreen() {
  const router = useRouter();
  const { side } = useLocalSearchParams<{ side?: string }>();
  const { signOut } = useAuth();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A double tap on slow data must not send twice.
  const inFlight = useRef(false);
  const rider = side === "rider";
  const lines = rider ? [...ACCOUNT_DELETION_SUMMARY, ...ACCOUNT_DELETION_RIDER_SUMMARY] : ACCOUNT_DELETION_SUMMARY;
  const confirmed = isAccountDeletionConfirmed(typed);

  function back() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  async function onDelete() {
    if (!confirmed || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const result = await deleteAccount();
      if (result.status === "deleted") {
        // The server already ended every session: sign this phone out without asking it again.
        await signOut({ scope: "local", forgetLock: true });
        router.replace("/");
        return;
      }
      setProblem(result.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <AppScreen pinHeader header={<AppHeader tone="blue" eyebrow="Account" title="Delete your account" onBack={back} />}>
      <Section key="what" title="What happens">
        <Card>
          {lines.map((line, i) => (
            <View key={i} style={[styles.row, i > 0 && styles.gap]}>
              <Text style={styles.bullet}>•</Text>
              <Text style={styles.line}>{line}</Text>
            </View>
          ))}
          <Text style={[styles.warning, styles.gap]}>{"This can't be undone."}</Text>
        </Card>
      </Section>
      <Section key="confirm" title="Confirm">
        <Card>
          <TextField
            label={`Type ${ACCOUNT_DELETION_CONFIRM_WORD} to confirm`}
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!busy}
            accessibilityLabel={`Type ${ACCOUNT_DELETION_CONFIRM_WORD} to confirm deleting your account`}
          />
          {problem ? (
            <View style={styles.gap}>
              <Notice>{problem}</Notice>
            </View>
          ) : null}
          <View style={styles.gap}>
            <KitButton
              label="Delete my account"
              variant="danger"
              icon="trash-outline"
              onPress={() => void onDelete()}
              disabled={!confirmed}
              loading={busy}
            />
          </View>
          <View style={styles.gap}>
            <KitButton label="Keep my account" variant="quiet" onPress={back} disabled={busy} />
          </View>
        </Card>
      </Section>
      <Section key="help" title="Questions">
        <Card>
          <Text style={styles.line}>Ask Norte before you delete, or if something here is stopping you.</Text>
          <ContactNorte />
        </Card>
      </Section>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: space.sm,
  },
  bullet: {
    ...type.body,
    color: color.textMuted,
  },
  line: {
    ...type.body,
    color: color.text,
    flex: 1,
  },
  warning: {
    ...type.label,
    color: color.danger,
  },
  gap: {
    marginTop: space.md,
  },
});
