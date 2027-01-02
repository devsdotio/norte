import {
  ErrandStatus,
  canReportWrongPin,
  formatFallbackCountdown,
  secondsUntilHandoffFallback,
  centavosToPhp,
  doorGoodsCentavos,
  isChatOpen,
  nextRiderStatus,
  reportablePins,
  riderJobPayCentavos,
  riderReleasable,
  type PinKind,
} from "@norte/shared";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import {
  Card,
  Icon,
  KitButton,
  Notice,
  StatusPill,
  StepProgress,
  SummaryRow,
  SwipeButton,
  TextField,
  color,
  space,
  type,
  type IconName,
} from "@/components/kit";
import { OtpField } from "@/components/otp-field";
import { MessageButton } from "@/features/chat/MessageButton";
import type { ErrandCustomer, ErrandRow } from "@/lib/errands";

import { BudgetRequestForm, type BudgetForm } from "./BudgetRequestForm";
import { ADVANCE_LABEL, STATUS_LABEL, jobStepFor, jobSteps } from "./catalog";
import { CustomerLine } from "./CustomerLine";
import { JobInfo } from "./JobInfo";
import { JobMap } from "./JobMap";
import { JobTitle } from "./JobTitle";
import { newCustomerSpendLine } from "./over-cap";
import { ReceiptSheet } from "./ReceiptSheet";

import { ContactNorte } from "@/features/shared/ContactNorte";
import { ErrandItemPhotos } from "@/features/shared/ItemPhotos";
import { pesoFromCentavos as peso } from "@/features/shared/money";

/** Done shopping (spec 2026-12-19 §4.3): camera, then the total on a keypad sheet, then a swipe. */
export type ReceiptForm = {
  amount: string;
  /** From the latest value, so two quick taps in one frame both count. */
  onAmount: (update: (prev: string) => string) => void;
  photoAttached: boolean;
  /** Shown in the sheet; absent in the prototype. */
  photoUri?: string | null;
  /** Done shopping: the camera if there is no photo yet, then the sheet. */
  onDone: () => void;
  onRetake: () => void;
  sheetOpen: boolean;
  /** Closes the sheet; the photo and the total are kept. */
  onClose: () => void;
  onSubmit: () => void;
  /** F6.5: over what the rider may spend, the swipe asks the customer for the typed total. */
  onAskApproval?: () => void;
  busy: boolean;
};

export type SettleForm = {
  /** null until the receipt total is read on a rider-fronted Pabili: never show fees alone as the amount. */
  dueCentavos: number | null;
  /** Receipt goods collected at the door (0 when the customer paid the store). */
  receiptGoodsCentavos: number;
  /** F9.1: the customer's voucher. The rider collects that much less; Norte adds it to their credit. null = not
   * read yet (or the read failed): no "Collect" estimate is shown, since the full fee would be too much. */
  voucherCentavos?: number | null;
  /** Why `dueCentavos` is null. */
  unknown?: "loading" | "error";
  /** Read the receipt again after a failed lookup. */
  onRetry?: () => void;
  cash: string;
  onCash: (text: string) => void;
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
  /** Set when the last photo couldn't be saved: sends that same photo. */
  onSendAgain?: () => void;
  busy: boolean;
};

/** At the door (ADR-050/051): "I'm here", then the customer's handoff code when ops requires it. */
export type DoorForm = {
  /** When the rider tapped "I'm here"; null before. */
  arrivedAt: string | null;
  arriving: boolean;
  onArrive: () => void;
  /** "You're 450 m from the drop-off pin…", shown under "I'm here". */
  arriveError: string | null;
  /** A high-value order (receipt at or above the ops amount): the job completes only with the customer's code or
   * through "Can't get the code?". Other orders show no code step. */
  codeRequired: boolean;
  code: string;
  onCode: (code: string) => void;
  codeState: "idle" | "checking" | "ok" | "wrong" | "locked";
  /** "Wrong code, 4 tries left." and the like. */
  codeMessage: string | null;
  onOpenFallback: () => void;
  /** The rider reported "not here" or "refused": Norte follows up. */
  reported: boolean;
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
  door: DoorForm;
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
  door,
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
  const estCollect =
    settle.voucherCentavos === null
      ? null
      : estDoorGoods +
        job.deliveryFeeCentavos -
        Math.min(settle.voucherCentavos ?? 0, job.deliveryFeeCentavos) +
        job.serviceFeeCentavos;
  const pinsLeft = reportablePins(job.kind, job.pickupPoint != null).filter(
    (pin) => !pinReport.reported.includes(pin),
  );

  const mainVariant = main ? "accent" : "primary";
  const problem = error ? <Notice>{error}</Notice> : null;

  return (
    <Card style={{ gap: space.lg }}>
      <View style={{ gap: space.md }}>
        {/* Status, and what the rider earns in a price pill: the same top row as the incoming card. */}
        <View style={styles.top}>
          <StatusPill tone="graphite" label={STATUS_LABEL[job.status] ?? job.status} />
          <StatusPill
            size="lg"
            tone="success"
            label={`+${peso(riderJobPayCentavos(job))}`}
            accessibilityLabel={`You earn ${peso(riderJobPayCentavos(job))} after Norte's commission`}
          />
        </View>
        <JobTitle job={job} />
        {/* Money to keep in mind on this job, as pills: what to collect at the door and the new-customer cap. */}
        {(job.status !== ErrandStatus.InTransit && estCollect != null) || job.goodsCapCentavos != null ? (
          <View style={styles.facts}>
            {job.status !== ErrandStatus.InTransit && estCollect != null ? (
              <StatusPill
                tone="info"
                icon="cash-outline"
                label={`Collect ~${peso(estCollect)}`}
                accessibilityLabel={`Est. collect at door ${peso(estCollect)}`}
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
      </View>

      <StepProgress tone="light" steps={jobSteps(job.kind)} current={jobStepFor(job.status)} />

      {/* Outside the shopping step, so the sheet can slide away after the receipt moves the job on. */}
      {isPabili ? <ReceiptSheet job={job} receipt={receipt} budget={budget} error={error ?? null} locked={locked} /> : null}
      {isPabili && job.status === ErrandStatus.Purchasing ? (
        <View style={styles.stage}>
          <StageTitle icon="basket-outline">Shopping</StageTitle>
          <Text style={styles.stageHint}>
            {receipt.photoAttached
              ? "Receipt photo taken. Enter the total to head out."
              : "Paid? Tap Done shopping and snap the receipt."}
          </Text>
          {budget ? <BudgetRequestForm form={budget} locked={locked} /> : null}
          {receipt.sheetOpen ? null : problem}
          <KitButton
            variant={mainVariant}
            label={receipt.photoAttached ? "Enter receipt total" : "Done shopping"}
            icon={receipt.photoAttached ? "keypad-outline" : "camera-outline"}
            onPress={receipt.onDone}
            loading={receipt.busy}
            disabled={receipt.busy || locked}
          />
        </View>
      ) : job.status === ErrandStatus.InTransit && door.arrivedAt == null ? (
        // ADR-051: "I'm here" within 200 m of the pin tells the customer to get their code ready.
        <View style={styles.stage}>
          <StageTitle icon="bicycle-outline">Delivering</StageTitle>
          <Text style={styles.stageHint}>
            At the customer&apos;s door? Tap I&apos;m here so they know you&apos;ve arrived.
          </Text>
          {door.arriveError ? <Notice tone="info">{door.arriveError}</Notice> : null}
          {problem}
          <KitButton
            variant={mainVariant}
            label="I'm here"
            icon="location"
            onPress={door.onArrive}
            loading={door.arriving}
            disabled={door.arriving || locked}
          />
        </View>
      ) : job.status === ErrandStatus.InTransit ? (
        <View style={styles.stage}>
          {/* High-value orders only (ADR-050, decided 2026-12-20): every other drop-off is photo + swipe. */}
          {!door.codeRequired ? null : door.codeState === "ok" ? (
            <>
              <StageTitle icon="key-outline">Handoff code</StageTitle>
              <JobInfo icon="checkmark-circle">Code checked. Hand over the items and collect.</JobInfo>
            </>
          ) : (
            <>
              <StageTitle icon="key-outline">Handoff code</StageTitle>
              <Text style={styles.stageHint}>Ask the customer for the 4-digit code in their Norte app.</Text>
              <OtpField
                tone="light"
                label="Handoff code"
                smsAutofill={false}
                length={4}
                value={door.code}
                onChangeText={door.onCode}
                error={door.codeState === "wrong" || door.codeState === "locked"}
              />
              {door.codeState === "checking" ? <Text style={styles.stageHint}>Checking…</Text> : null}
              {door.codeMessage ? <Notice>{door.codeMessage}</Notice> : null}
            </>
          )}
          {door.reported ? (
            <Notice tone="info">
              Reported to Norte. Keep the items safe; Norte will contact you about what to do.
            </Notice>
          ) : null}
          <StageTitle icon="camera-outline" next>Drop-off photo</StageTitle>
          <Text style={styles.stageHint}>
            Photograph the items at the door, without faces. It&apos;s needed before you collect.
          </Text>
          {dropoff.onSendAgain ? (
            <View style={{ gap: space.sm }}>
              <KitButton
                variant={mainVariant}
                icon="cloud-upload-outline"
                label="Send photo again"
                onPress={dropoff.onSendAgain}
                loading={dropoff.busy}
                disabled={dropoff.busy || locked}
              />
              <KitButton
                variant="outline"
                icon="camera-outline"
                label="Take a new photo"
                onPress={dropoff.onTake}
                disabled={dropoff.busy || locked}
              />
            </View>
          ) : (
            <KitButton
              variant={dropoff.photoTaken ? "outline" : mainVariant}
              icon={dropoff.photoTaken ? "checkmark-circle" : "camera-outline"}
              label={dropoff.photoTaken ? "Photo saved. Retake it" : "Take drop-off photo"}
              onPress={dropoff.onTake}
              loading={dropoff.busy}
              disabled={dropoff.busy || locked}
            />
          )}
          <StageTitle icon="cash-outline" next>Cash at the door</StageTitle>
          {settle.dueCentavos == null ? (
            // A rider-fronted Pabili whose receipt total isn't read: fees alone would be too little to collect.
            <View style={{ gap: space.sm }}>
              <Notice tone={settle.unknown === "error" ? "danger" : "info"}>
                {settle.unknown === "error"
                  ? "We couldn't load the receipt total, so the amount to collect isn't shown. Check your signal and try again."
                  : "Loading the receipt total…"}
              </Notice>
              {settle.unknown === "error" && settle.onRetry ? (
                <KitButton
                  variant="outline"
                  icon="refresh"
                  label="Retry"
                  onPress={settle.onRetry}
                  disabled={settle.busy || locked}
                />
              ) : null}
            </View>
          ) : (
            <CashAtDoor
              job={job}
              isPabili={isPabili}
              settle={{ ...settle, dueCentavos: settle.dueCentavos }}
              locked={locked}
            />
          )}
          {problem}
          <SwipeButton
            label={
              !door.codeRequired || door.codeState === "ok"
                ? "Cash collected · Complete"
                : "Enter the code to complete"
            }
            onConfirm={settle.onSubmit}
            loading={settle.busy}
            loadingLabel="Completing…"
            disabled={
              locked ||
              !dropoff.photoTaken ||
              settle.dueCentavos == null ||
              !(!door.codeRequired || door.codeState === "ok")
            }
            testID="settle-confirm"
          />
          {door.codeRequired && door.codeState !== "ok" ? (
            <FallbackLink
              arrivedAt={door.arrivedAt}
              onOpen={door.onOpenFallback}
              disabled={locked}
            />
          ) : null}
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

      {/* Details after the stage: the next step is what the rider opens this card for. */}
      <View style={styles.details}>
        {/* F2.1 — the customer's photos, kept at hand while shopping. */}
        {isPabili ? <ErrandItemPhotos errandId={job.id} /> : null}
        <CustomerLine customer={customer} />
        {sellerProof ? (
          <JobInfo icon="receipt-outline">
            {sellerProof.note ? `Seller paid: ${sellerProof.note}` : "The customer added the seller's payment screenshot."}
          </JobInfo>
        ) : null}
        {sellerProof?.onOpenScreenshot ? (
          <KitButton variant="quiet" icon="image-outline" label="View payment screenshot" onPress={sellerProof.onOpenScreenshot} />
        ) : null}
        {isChatOpen(job.status) ? <MessageButton errandId={job.id} /> : null}
      </View>

      <JobMap job={job} navigate />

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
        <View>
          <JobInfo icon="help-circle-outline">Problem with this job? Contact Norte.</JobInfo>
          <ContactNorte compact />
        </View>
      ) : null}
    </Card>
  );
}

/** What this stage asks for, with its icon. `next` sets it apart from the step above. */
function StageTitle({ icon, next, children }: { icon: IconName; next?: boolean; children: string }) {
  return (
    <View style={[styles.stageHead, next && { marginTop: space.sm }]}>
      <Icon name={icon} size={20} color={color.blue} />
      <Text style={styles.stageTitle}>{children}</Text>
    </View>
  );
}

/** "Can't get the code?": counts down to the 5-minute mark after "I'm here" (open at once when the code locked). */
function FallbackLink({
  arrivedAt,
  onOpen,
  disabled,
}: {
  arrivedAt: string | null;
  onOpen: () => void;
  disabled: boolean;
}) {
  const [now, setNow] = useState(() => new Date());
  const left = secondsUntilHandoffFallback(arrivedAt, now);
  useEffect(() => {
    if (left == null || left <= 0) return;
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [left]);
  if (left == null) return null;
  return (
    <KitButton
      variant="quiet"
      icon="help-buoy-outline"
      label={left > 0 ? `Can't get the code? (${formatFallbackCountdown(left)})` : "Can't get the code?"}
      onPress={onOpen}
      disabled={disabled || left > 0}
    />
  );
}

/** The amount to collect, once it is known, and the cash field with its one-tap exact amount. */
function CashAtDoor({
  job,
  isPabili,
  settle,
  locked,
}: {
  job: ErrandRow;
  isPabili: boolean;
  settle: SettleForm & { dueCentavos: number };
  locked: boolean;
}) {
  const voucher = Math.min(settle.voucherCentavos ?? 0, job.deliveryFeeCentavos);
  return (
    <>
      <View>
        {isPabili && settle.receiptGoodsCentavos > 0 ? (
          <SummaryRow icon="receipt-outline" label="Receipt goods" value={peso(settle.receiptGoodsCentavos)} />
        ) : null}
        <SummaryRow icon="bicycle-outline" label="Delivery" value={peso(job.deliveryFeeCentavos)} />
        {voucher > 0 ? <SummaryRow icon="pricetag-outline" label="Customer voucher" value={`−${peso(voucher)}`} /> : null}
        {job.serviceFeeCentavos > 0 ? <SummaryRow icon="add-circle-outline" label="Service fee" value={peso(job.serviceFeeCentavos)} /> : null}
        <SummaryRow icon="cash-outline" strong label="Collect" value={peso(settle.dueCentavos)} />
        {voucher > 0 ? (
          <Text style={styles.voucherNote}>
            You still get the full {peso(job.deliveryFeeCentavos)} delivery fee: {peso(job.deliveryFeeCentavos - voucher)} cash +{" "}
            {peso(voucher)} Norte credit.
          </Text>
        ) : null}
      </View>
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
    </>
  );
}

const styles = StyleSheet.create({
  voucherNote: { ...type.caption, color: color.textMuted, marginTop: space.xs },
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
  stage: {
    gap: space.md,
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
  },
  details: {
    gap: space.md,
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
  },
  stageHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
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
