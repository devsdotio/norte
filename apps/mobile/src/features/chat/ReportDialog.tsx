import { CHAT_REPORT_REASONS, ERRAND_CHAT, chatReportReasonLabel, type ChatReportReason } from "@norte/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Chip, Dialog, KitButton, Notice, TextField, space, type IconName } from "@/components/kit";
import { showNotice } from "@/lib/confirm";
import { reportChatMessage } from "@/lib/errand-chat";

const REASON_ICON: Record<ChatReportReason, IconName> = {
  harassment: "hand-left-outline",
  scam: "cash-outline",
  inappropriate: "eye-off-outline",
  other: "ellipsis-horizontal",
};

/** Tells Norte about a message. Mount it with a new `key` per message for a fresh form. */
export function ReportDialog({ messageId, onClose }: { messageId: number; onClose: () => void }) {
  const [reason, setReason] = useState<ChatReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!reason) return;
    setBusy(true);
    setError(null);
    const result = await reportChatMessage({ messageId, reason, note });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onClose();
    showNotice({ title: "Report sent", message: "Norte will read this chat and follow up. The other person isn't told." });
  }

  return (
    <Dialog
      visible
      title="What's wrong with it?"
      body="Norte will read this chat. The other person isn't told."
      onDismiss={busy ? undefined : onClose}
      actions={
        <>
          <KitButton label="Send report" icon="send" onPress={() => void submit()} loading={busy} disabled={busy || !reason} />
          <KitButton variant="quiet" label="Cancel" onPress={onClose} disabled={busy} />
        </>
      }
    >
      <View style={styles.form}>
        <View style={styles.reasons} accessibilityRole="radiogroup">
          {CHAT_REPORT_REASONS.map((r) => (
            <Chip
              key={r}
              icon={REASON_ICON[r]}
              label={chatReportReasonLabel[r]}
              selected={reason === r}
              onPress={() => setReason(r)}
            />
          ))}
        </View>
        <TextField
          label="Anything to add? (optional)"
          value={note}
          onChangeText={setNote}
          maxLength={ERRAND_CHAT.reportNoteMaxChars}
          multiline
        />
        {error ? <Notice>{error}</Notice> : null}
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  form: {
    alignSelf: "stretch",
    gap: space.lg,
    marginTop: space.lg,
  },
  reasons: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.sm,
  },
});
