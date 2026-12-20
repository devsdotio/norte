import { cleanReceivedBy, handoffProblemLabel, type HandoffProblemKind } from "@norte/shared";
import { useState } from "react";
import { View } from "react-native";

import { Dialog, KitButton, Notice, OptionCard, TextField, space, type IconName } from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";

export type HandoffFallbackChoice =
  | { kind: "left_with_someone"; receivedBy: string; note: string }
  | { kind: "customer_absent"; note: string }
  | { kind: "customer_refused"; note: string };

export type HandoffFallbackDialogProps = {
  /** The job at the door; null hides the dialog. */
  job: ErrandRow | null;
  /** What the rider typed as cash collected, shown so "left with someone" settles the right amount. */
  cashLabel: string | null;
  busy: boolean;
  error: string | null;
  onSubmit: (choice: HandoffFallbackChoice) => void;
  onMessage: () => void;
  onClose: () => void;
};

const ICON: Record<HandoffProblemKind, IconName> = {
  left_with_someone: "people-outline",
  customer_absent: "person-remove-outline",
  customer_refused: "hand-left-outline",
};

const HINT: Record<HandoffProblemKind, string> = {
  left_with_someone: "A guard, family member or neighbour took the items and paid.",
  customer_absent: "Nobody answered. Message the customer in Norte first.",
  customer_refused: "The customer won't take the items or pay.",
};

/**
 * "Can't get the code?" (spec 2026-12-19 §4.6): opens 5 minutes after "I'm here", or at once when the code locked.
 * Left with someone completes the job and Norte reviews it; the other two keep the job open for Norte to decide.
 */
export function HandoffFallbackDialog({ job, cashLabel, busy, error, onSubmit, onMessage, onClose }: HandoffFallbackDialogProps) {
  const [kind, setKind] = useState<HandoffProblemKind | null>(null);
  const [receivedBy, setReceivedBy] = useState("");
  const [note, setNote] = useState("");

  const [seenJob, setSeenJob] = useState(job?.id);
  if (job?.id !== seenJob) {
    setSeenJob(job?.id);
    setKind(null);
    setReceivedBy("");
    setNote("");
  }

  const ready =
    kind === "left_with_someone"
      ? cleanReceivedBy(receivedBy) != null && cashLabel != null
      : kind === "customer_refused"
        ? note.trim().length > 0
        : kind === "customer_absent";

  const submit = () => {
    if (!kind || !ready) return;
    if (kind === "left_with_someone") onSubmit({ kind, receivedBy, note });
    else onSubmit({ kind, note });
  };

  return (
    <Dialog
      visible={job != null}
      icon="help-buoy-outline"
      title="Can't get the code?"
      body="Tell Norte what happened. Keep the drop-off photo: it shows you were here with the items."
      onDismiss={busy ? undefined : onClose}
      actions={
        <>
          <KitButton
            label={kind === "left_with_someone" ? `Complete · ${cashLabel ?? "enter cash first"}` : "Tell Norte"}
            icon={kind === "left_with_someone" ? "checkmark-done" : "send"}
            onPress={submit}
            loading={busy}
            disabled={busy || !ready}
          />
          <KitButton variant="quiet" label="Back" onPress={onClose} disabled={busy} />
        </>
      }
    >
      {job ? (
        <View style={{ alignSelf: "stretch", gap: space.sm, marginTop: space.md }}>
          {(["left_with_someone", "customer_absent", "customer_refused"] as const).map((k) => (
            <OptionCard
              key={k}
              icon={ICON[k]}
              title={handoffProblemLabel(k)}
              detail={HINT[k]}
              selected={kind === k}
              onPress={() => setKind(k)}
            />
          ))}
          {kind === "left_with_someone" ? (
            <>
              <TextField
                label="Who received it?"
                placeholder="e.g. Guard, sister"
                value={receivedBy}
                onChangeText={setReceivedBy}
                maxLength={80}
                testID="handoff-received-by"
              />
              {cashLabel == null ? <Notice tone="info">Enter the cash collected on the job card first.</Notice> : null}
            </>
          ) : null}
          {kind === "customer_absent" ? (
            <KitButton variant="outline" icon="chatbubble-outline" label="Message the customer" onPress={onMessage} disabled={busy} />
          ) : null}
          {kind === "customer_refused" || kind === "customer_absent" ? (
            <TextField
              label={kind === "customer_refused" ? "What did they say?" : "Note for Norte (optional)"}
              value={note}
              onChangeText={setNote}
              maxLength={300}
              multiline
            />
          ) : null}
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </View>
      ) : null}
    </Dialog>
  );
}
