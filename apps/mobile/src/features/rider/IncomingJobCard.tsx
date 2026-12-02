import { StyleSheet, Text, View } from "react-native";

import { Card, KitButton, StatusPill, color, space, type } from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";

import { formatCountdown } from "./catalog";
import { JobInfo } from "./JobInfo";

import { pesoFromCentavos as peso } from "@/features/shared/money";

type IncomingJobCardProps = {
  job: ErrandRow;
  remaining: number | null;
  acting: boolean;
  locked: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

/** A customer picked this rider: countdown, details, Accept / Decline. */
export function IncomingJobCard({ job, remaining, acting, locked, onAccept, onDecline }: IncomingJobCardProps) {
  const expired = remaining === 0;

  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.top}>
        <StatusPill
          icon={expired ? "close-circle" : "timer-outline"}
          tone={expired ? "danger" : "coral"}
          label={
            remaining == null ? "Waiting" : expired ? "Window expired" : `Confirm in ${formatCountdown(remaining)}`
          }
        />
        <Text style={styles.fee}>+{peso(job.deliveryFeeCentavos)}</Text>
      </View>

      <Text style={styles.title} numberOfLines={3}>
        {job.description ?? "Pabili request"}
      </Text>

      <View style={{ gap: space.sm }}>
        <JobInfo icon="wallet-outline">{`Budget ${peso(job.estimatedGoodsCentavos)} — you front this`}</JobInfo>
        <JobInfo icon="location-outline">{job.dropoffLandmark}</JobInfo>
        {job.pickupHint ? <JobInfo icon="storefront-outline">{job.pickupHint}</JobInfo> : null}
      </View>

      <View style={styles.actions}>
        <KitButton flex variant="outline" label="Decline" onPress={onDecline} disabled={expired || locked} />
        <KitButton
          flex
          label="Accept"
          icon="checkmark"
          onPress={onAccept}
          loading={acting}
          disabled={expired || locked}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fee: {
    ...type.label,
    color: color.text,
  },
  title: {
    ...type.title,
    fontSize: 19,
    lineHeight: 24,
    color: color.text,
  },
  actions: {
    flexDirection: "row",
    gap: space.sm,
    marginTop: space.xs,
  },
});
