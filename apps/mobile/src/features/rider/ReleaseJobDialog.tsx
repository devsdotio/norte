import { RIDER_RELEASE_REASONS, RIDER_RELEASE_REASON_LABELS, type RiderReleaseReason } from "@norte/shared";
import { useState } from "react";
import { View } from "react-native";

import { Dialog, KitButton, OptionCard, space, type IconName } from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";

type ReleaseJobDialogProps = {
  /** The job being given back; null hides the dialog. */
  job: ErrandRow | null;
  busy: boolean;
  onSubmit: (reason: RiderReleaseReason) => void;
  onClose: () => void;
};

const REASON_ICON: Record<RiderReleaseReason, IconName> = {
  vehicle: "construct-outline",
  emergency: "medkit-outline",
  too_far: "navigate-outline",
  other: "ellipsis-horizontal",
};

/**
 * "Can't do this job?" (F5.2): the rider says why and gives the job back. Only before buying or picking anything up
 * (`riderReleasable`); the customer picks another rider and Norte keeps the reason.
 */
export function ReleaseJobDialog({ job, busy, onSubmit, onClose }: ReleaseJobDialogProps) {
  const [reason, setReason] = useState<RiderReleaseReason | null>(null);

  // Fresh choice for each job.
  const [seenJob, setSeenJob] = useState(job?.id);
  if (job?.id !== seenJob) {
    setSeenJob(job?.id);
    setReason(null);
  }

  return (
    <Dialog
      visible={job != null}
      icon="return-up-back-outline"
      title="Give this job back?"
      body="The customer picks another rider. Your cash and credit for this job come back to you. Norte sees the reason you choose."
      onDismiss={busy ? undefined : onClose}
      actions={
        <>
          <KitButton
            label="Give job back"
            icon="return-up-back"
            onPress={() => reason && onSubmit(reason)}
            loading={busy}
            disabled={busy || reason == null}
          />
          <KitButton variant="quiet" label="Keep the job" onPress={onClose} disabled={busy} />
        </>
      }
    >
      {job ? (
        <View style={{ alignSelf: "stretch", gap: space.sm, marginTop: space.md }}>
          {RIDER_RELEASE_REASONS.map((r) => (
            <OptionCard
              key={r}
              icon={REASON_ICON[r]}
              title={RIDER_RELEASE_REASON_LABELS[r]}
              selected={reason === r}
              onPress={() => setReason(r)}
            />
          ))}
        </View>
      ) : null}
    </Dialog>
  );
}
