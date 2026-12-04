import { ErrandStatus, centavosToPhp, nextRiderStatus } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import {
  Card,
  KitButton,
  StatusPill,
  StepProgress,
  SummaryRow,
  TextField,
  color,
  space,
  type,
} from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";

import { ADVANCE_LABEL, STATUS_LABEL, jobStepFor, jobSteps } from "./catalog";
import { JobInfo } from "./JobInfo";
import { JobMap } from "./JobMap";

import { pesoFromCentavos as peso } from "@/features/shared/money";

export type ReceiptForm = {
  amount: string;
  onAmount: (text: string) => void;
  photoAttached: boolean;
  onAttach: () => void;
  onSubmit: () => void;
  busy: boolean;
};

export type SettleForm = {
  dueCentavos: number;
  receiptGoodsCentavos: number;
  tipCentavos: number;
  cash: string;
  onCash: (text: string) => void;
  tip: string;
  onTip: (text: string) => void;
  onSubmit: () => void;
  busy: boolean;
};

type ActiveJobCardProps = {
  job: ErrandRow;
  locked: boolean;
  advancing: boolean;
  onAdvance: () => void;
  receipt: ReceiptForm;
  settle: SettleForm;
};

/** A job in progress: tracker, then the one action its stage needs. */
export function ActiveJobCard({ job, locked, advancing, onAdvance, receipt, settle }: ActiveJobCardProps) {
  const next = nextRiderStatus(job.status, job.kind);
  const isPabili = job.kind === "pabili";

  return (
    <Card style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <StatusPill tone="graphite" label={STATUS_LABEL[job.status] ?? job.status} />
        <Text style={styles.title} numberOfLines={3}>
          {job.description ?? "Pabili request"}
        </Text>
        <JobInfo icon="location-outline">{job.dropoffLandmark}</JobInfo>
        {job.status !== ErrandStatus.InTransit ? (
          <JobInfo icon="cash-outline">
            {`Est. collect at door ${peso(job.estimatedGoodsCentavos + job.deliveryFeeCentavos + job.serviceFeeCentavos)}`}
          </JobInfo>
        ) : null}
      </View>

      <JobMap job={job} navigate />

      <StepProgress tone="light" steps={jobSteps(job.kind)} current={jobStepFor(job.status)} />

      {isPabili && job.status === ErrandStatus.Purchasing ? (
        <View style={styles.stage}>
          <Text style={styles.stageTitle}>Receipt</Text>
          <Text style={styles.stageHint}>Photograph the store receipt, then head to the customer.</Text>
          <TextField
            label="Receipt total"
            prefix="₱"
            keyboardType="decimal-pad"
            value={receipt.amount}
            onChangeText={receipt.onAmount}
            placeholder="0.00"
          />
          <KitButton
            variant="outline"
            icon={receipt.photoAttached ? "checkmark-circle" : "camera-outline"}
            label={receipt.photoAttached ? "Photo taken. Retake it" : "Take receipt photo"}
            onPress={receipt.onAttach}
            disabled={receipt.busy || locked}
          />
          <KitButton
            label="Submit receipt & head out"
            icon="arrow-forward"
            onPress={receipt.onSubmit}
            loading={receipt.busy}
            disabled={receipt.busy || locked}
          />
        </View>
      ) : job.status === ErrandStatus.InTransit ? (
        <View style={styles.stage}>
          <Text style={styles.stageTitle}>Cash at the door</Text>
          <View>
            {isPabili ? <SummaryRow label="Receipt goods" value={peso(settle.receiptGoodsCentavos)} /> : null}
            <SummaryRow label="Delivery" value={peso(job.deliveryFeeCentavos)} />
            {job.serviceFeeCentavos > 0 ? (
              <SummaryRow label="Service fee" value={peso(job.serviceFeeCentavos)} />
            ) : null}
            {settle.tipCentavos > 0 ? <SummaryRow label="Tip" value={peso(settle.tipCentavos)} /> : null}
            <SummaryRow strong label="Collect" value={peso(settle.dueCentavos)} />
          </View>
          <View style={styles.pair}>
            <View style={{ flex: 1 }}>
              <TextField
                label="Cash collected"
                prefix="₱"
                keyboardType="decimal-pad"
                value={settle.cash}
                onChangeText={settle.onCash}
                placeholder="0"
              />
              {/* The amount is right above; one tap instead of retyping it. */}
              <KitButton
                variant="quiet"
                icon="checkmark-circle-outline"
                label={`Exact ${peso(settle.dueCentavos)}`}
                onPress={() => settle.onCash(String(centavosToPhp(settle.dueCentavos)))}
                disabled={settle.busy || locked}
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextField
                label="Tip (optional)"
                prefix="₱"
                keyboardType="decimal-pad"
                value={settle.tip}
                onChangeText={settle.onTip}
                placeholder="0"
              />
            </View>
          </View>
          <KitButton
            label="Confirm cash & complete"
            icon="checkmark-done"
            onPress={settle.onSubmit}
            loading={settle.busy}
            disabled={settle.busy || locked}
          />
        </View>
      ) : next ? (
        <KitButton
          label={ADVANCE_LABEL[next] ?? next}
          icon="arrow-forward"
          onPress={onAdvance}
          loading={advancing}
          disabled={locked}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: {
    ...type.title,
    fontSize: 19,
    lineHeight: 24,
    color: color.text,
  },
  stage: {
    gap: space.md,
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
  },
  stageTitle: {
    ...type.label,
    color: color.text,
  },
  stageHint: {
    ...type.caption,
    color: color.textMuted,
    marginTop: -space.sm,
  },
  pair: {
    flexDirection: "row",
    gap: space.sm,
  },
});
