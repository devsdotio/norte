import { RIDER_DECLINE_REASON_MAX, RIDER_DECLINE_SUGGESTIONS, riderDeclineReason } from "@norte/shared";
import { useState } from "react";
import { View } from "react-native";

import { Chip, Dialog, KitButton, TextField, space } from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";

type DeclineJobDialogProps = {
  /** The request being declined; null hides the dialog. */
  job: ErrandRow | null;
  busy: boolean;
  /** Why it failed on the server, shown under the field. */
  error?: string | null;
  onSubmit: (reason: string) => void;
  onClose: () => void;
};

/**
 * Decline a pick, with a reason (F2.3): tap a suggestion pill or type one. The request goes back to the customer to
 * pick another rider; Norte keeps the reason, the customer doesn't see it. Can't be undone, so the button is red.
 */
export function DeclineJobDialog({ job, busy, error, onSubmit, onClose }: DeclineJobDialogProps) {
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);

  // A fresh, empty reason for each request.
  const [seenJob, setSeenJob] = useState(job?.id);
  if (job?.id !== seenJob) {
    setSeenJob(job?.id);
    setText("");
    setTried(false);
  }

  const check = riderDeclineReason(text);
  const fieldError = error ?? (tried && !check.ok ? check.error : undefined);

  return (
    <Dialog
      visible={job != null}
      icon="close-circle-outline"
      title="Decline this request?"
      body="It goes back to the customer to pick another rider. Tell Norte why; the customer won't see it."
      onDismiss={busy ? undefined : onClose}
      actions={
        <>
          <KitButton
            variant="danger"
            label="Decline request"
            icon="close"
            onPress={() => {
              setTried(true);
              if (check.ok) onSubmit(check.reason);
            }}
            loading={busy}
            disabled={busy}
          />
          <KitButton variant="quiet" label="Keep the request" onPress={onClose} disabled={busy} />
        </>
      }
    >
      {job ? (
        <View style={{ alignSelf: "stretch", gap: space.md, marginTop: space.md }}>
          {/* One tap fills the field; the rider can still edit it. */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityLabel="Suggested reasons">
            {RIDER_DECLINE_SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} selected={text.trim() === s} onPress={() => setText(s)} />
            ))}
          </View>
          <TextField
            label="Reason"
            icon="create-outline"
            value={text}
            onChangeText={setText}
            placeholder="Or type your own"
            maxLength={RIDER_DECLINE_REASON_MAX}
            multiline
            error={fieldError}
            editable={!busy}
          />
        </View>
      ) : null}
    </Dialog>
  );
}
