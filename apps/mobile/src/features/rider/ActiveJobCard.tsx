import {
  ErrandStatus,
  canReportWrongPin,
  centavosToPhp,
  doorGoodsCentavos,
  isChatOpen,
  nextRiderStatus,
  reportablePins,
  riderReleasable,
  type PinKind,
} from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import {
  Card,
  KitButton,
  Notice,
  StatusPill,
  StepProgress,
  SummaryRow,
  TextField,
  color,
  space,
  type,
} from "@/components/kit";
import { MessageButton } from "@/features/chat/MessageButton";
import type { ErrandCustomer, ErrandRow } from "@/lib/errands";

import { BudgetRequestForm, type BudgetForm } from "./BudgetRequestForm";
import { ADVANCE_LABEL, STATUS_LABEL, jobStepFor, jobSteps } from "./catalog";
import { CustomerLine } from "./CustomerLine";
import { JobInfo } from "./JobInfo";
import { JobMap } from "./JobMap";
import { newCustomerSpendLine } from "./over-cap";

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
  /** Receipt goods collected at the door (0 when the customer paid the store). */
  receiptGoodsCentavos: number;
  tipCentavos: number;
  cash: string;
  onCash: (text: string) => void;
  tip: string;
  onTip: (text: string) => void;
  onSubmit: () => void;
  busy: boolean;
};

/** Padeliver: what the customer said about paying the seller (F3.4). */
export type SellerProofView = {
  note: string | null;
  onOpenScreenshot?: () => void;
};

/** Drop-off photo (ADR-031): taken at the door, saved at once, needed before settling. */
export type DropoffForm = {
  photoTaken: boolean;
  onTake: () => void;
  busy: boolean;
};

/** "Can't do this job?" (F5.2): opens ReleaseJobDialog. */
export type ReleaseForm = {
  onOpen: () => void;
};

/** "Pin was wrong" (ADR-031). */
export type PinReportForm = {
  reported: PinKind[];
  onOpen: () => void;
};

type ActiveJobCardProps = {
  job: ErrandRow;
  locked: boolean;
  advancing: boolean;
  /** This screen's main action: the stage's next button is coral. */
  main?: boolean;
  /** What went wrong on this job, shown above the button it belongs to. */
  error?: string | null;
  onAdvance: () => void;
  receipt: ReceiptForm;
  /** F6.5 — ask the customer for a bigger budget while shopping (not when they paid the store). */
  budget?: BudgetForm;
  settle: SettleForm;
  dropoff: DropoffForm;
  pinReport: PinReportForm;
  /** F5.2 — give the job back while nothing is in hand. */
  release?: ReleaseForm;
  sellerProof?: SellerProofView | null;
  /** F1.2 — the customer's name and track record; null until loaded or if hidden. */
  customer?: ErrandCustomer | null;
};

/** A job in progress: tracker, then the one action its stage needs. */
export function ActiveJobCard({
  job,
  locked,
  advancing,
  main,
  error,
  onAdvance,
  receipt,
  settle,
  dropoff,
  pinReport,
  release,
  budget,
  sellerProof,
  customer,
}: ActiveJobCardProps) {
  const next = nextRiderStatus(job.status, job.kind);
  const isPabili = job.kind === "pabili";
  // Goods are collected at the door only on a rider-fronted Pabili.
  const estDoorGoods = doorGoodsCentavos({
    kind: job.kind,
    settlementMode: job.settlementMode,
    goodsCentavos: job.estimatedGoodsCentavos,
  });
  const pinsLeft = reportablePins(job.kind, job.pickupPoint != null).filter(
    (pin) => !pinReport.reported.includes(pin),
  );

  const mainVariant = main ? "accent" : "primary";
  const problem = error ? <Notice>{error}</Notice> : null;

  return (
    <Card style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        {/* Status, and what the rider earns in a price pill: the same top row as the incoming card. */}
        <View style={styles.top}>
          <StatusPill tone="graphite" label={STATUS_LABEL[job.status] ?? job.status} />
          <StatusPill
            size="lg"
            tone="success"
            label={`+${peso(job.deliveryFeeCentavos + job.serviceFeeCentavos)}`}
            accessibilityLabel={`You earn ${peso(job.deliveryFeeCentavos + job.serviceFeeCentavos)}`}
          />
        </View>
        <Text style={styles.title} numberOfLines={3}>
          {job.description ?? (isPabili ? "Pabili request" : "Padeliver request")}
        </Text>
        <CustomerLine customer={customer} />
        {/* Money to keep in mind on this job, as pills: what to collect at the door and the new-customer cap. */}
        {job.status !== ErrandStatus.InTransit || job.goodsCapCentavos != null ? (
          <View style={styles.facts}>
            {job.status !== ErrandStatus.InTransit ? (
              <StatusPill
                tone="info"
                icon="cash-outline"
                label={`Collect ~${peso(estDoorGoods + job.deliveryFeeCentavos + job.serviceFeeCentavos)}`}
                accessibilityLabel={`Est. collect at door ${peso(estDoorGoods + job.deliveryFeeCentavos + job.serviceFeeCentavos)}`}
              />
            ) : null}
            {job.goodsCapCentavos != null ? (
              <StatusPill
                tone="warning"
                icon="alert-circle-outline"
                label={`New customer · max ${peso(job.goodsCapCentavos)}`}
                accessibilityLabel={newCustomerSpendLine(job.goodsCapCentavos)}
              />
            ) : null}
          </View>
        ) : null}
        <JobInfo icon="location-outline">{job.dropoffLandmark}</JobInfo>
        {!isPabili && job.pickupHint ? <JobInfo icon="cube-outline">{job.pickupHint}</JobInfo> : null}
        {sellerProof ? (
          <JobInfo icon="receipt-outline">
            {sellerProof.note ? `Seller paid: ${sellerProof.note}` : "The customer added the seller's payment screenshot."}
          </JobInfo>
        ) : null}
        {sellerProof?.onOpenScreenshot ? (
          <KitButton variant="quiet" icon="image-outline" label="View payment screenshot" onPress={sellerProof.onOpenScreenshot} />
        ) : null}
      </View>

      {isChatOpen(job.status) ? <MessageButton errandId={job.id} /> : null}

      <JobMap job={job} navigate />

      <StepProgress tone="light" steps={jobSteps(job.kind)} current={jobStepFor(job.status)} />

      {isPabili && job.status === ErrandStatus.Purchasing ? (
        <View style={styles.stage}>
          <Text style={styles.stageTitle}>Receipt</Text>
          <Text style={styles.stageHint}>Photograph the store receipt, then head to the customer.</Text>
          {budget ? <BudgetRequestForm form={budget} locked={locked} /> : null}
          <TextField
            label="Receipt total"
            testID="receipt-total"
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
          {problem}
          <KitButton
            variant={mainVariant}
            label="Submit receipt & head out"
            icon="arrow-forward"
            onPress={receipt.onSubmit}
            loading={receipt.busy}
            disabled={receipt.busy || locked}
          />
        </View>
      ) : job.status === ErrandStatus.InTransit ? (
        <View style={styles.stage}>
          <Text style={styles.stageTitle}>Drop-off photo</Text>
          <Text style={styles.stageHint}>
            Photograph the items at the customer&apos;s door. It&apos;s needed before you collect.
          </Text>
          <KitButton
            variant={dropoff.photoTaken ? "outline" : mainVariant}
            icon={dropoff.photoTaken ? "checkmark-circle" : "camera-outline"}
            label={dropoff.photoTaken ? "Photo saved. Retake it" : "Take drop-off photo"}
            onPress={dropoff.onTake}
            loading={dropoff.busy}
            disabled={dropoff.busy || locked}
          />
          <Text style={styles.stageTitle}>Cash at the door</Text>
          <View>
            {isPabili && settle.receiptGoodsCentavos > 0 ? (
              <SummaryRow label="Receipt goods" value={peso(settle.receiptGoodsCentavos)} />
            ) : null}
            <SummaryRow label="Delivery" value={peso(job.deliveryFeeCentavos)} />
            {job.serviceFeeCentavos > 0 ? (
              <SummaryRow label="Service fee" value={peso(job.serviceFeeCentavos)} />
            ) : null}
            {settle.tipCentavos > 0 ? <SummaryRow label="Tip" value={peso(settle.tipCentavos)} /> : null}
            <SummaryRow strong label="Collect" value={peso(settle.dueCentavos)} />
          </View>
          {/* Stacked, not side by side: full-width fields at the door, one-handed. */}
          <View style={styles.fields}>
            {/* A gap between the field and "Exact", so a thumb doesn't hit both. */}
            <View style={styles.fields}>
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
            <View>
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
          {problem}
          <KitButton
            variant={dropoff.photoTaken ? mainVariant : "primary"}
            label="Confirm cash & complete"
            icon="checkmark-done"
            onPress={settle.onSubmit}
            loading={settle.busy}
            disabled={settle.busy || locked || !dropoff.photoTaken}
          />
        </View>
      ) : next ? (
        <>
          {problem}
          <KitButton
            variant={mainVariant}
            label={ADVANCE_LABEL[next] ?? next}
            icon="arrow-forward"
            onPress={onAdvance}
            loading={advancing}
            disabled={locked}
          />
        </>
      ) : null}

      {/* The exits come after the stage's main action, so the one button the rider needs every time stays first. */}
      {canReportWrongPin(job.status) && pinsLeft.length > 0 ? (
        <KitButton
          variant="quiet"
          icon="flag-outline"
          label="Pin was wrong?"
          onPress={pinReport.onOpen}
          disabled={locked}
        />
      ) : pinReport.reported.length > 0 ? (
        <JobInfo icon="flag-outline">Pin reported. Norte will follow up; your fee stays the same.</JobInfo>
      ) : null}

      {release && riderReleasable(job.status) ? (
        <KitButton
          variant="quiet"
          icon="return-up-back-outline"
          label="Can't do this job?"
          onPress={release.onOpen}
          disabled={locked}
        />
      ) : job.status === ErrandStatus.Purchasing || job.status === ErrandStatus.InTransit ? (
        // Goods may be in hand or bought with the rider's cash: ops sorts it out (an admin cancel opens a case to settle).
        <JobInfo icon="help-circle-outline">Problem with this job? Contact Norte.</JobInfo>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.sm,
  },
  title: {
    ...type.section,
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
  fields: {
    gap: space.sm,
  },
});
