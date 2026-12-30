import { commissionOnDeliveryCentavos, doorGoodsCentavos, riderJobPayCentavos } from "@norte/shared";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card, KitButton, Notice, StatusPill, color, space, type } from "@/components/kit";
import type { ErrandCustomer, ErrandRow } from "@/lib/errands";
import { fetchRiderErrandDiscount, riderSplitLabel } from "@/lib/vouchers";

import { formatCountdown } from "./catalog";
import { CustomerLine } from "./CustomerLine";
import { JobInfo } from "./JobInfo";
import { JobMap } from "./JobMap";
import { newCustomerSpendLine } from "./over-cap";

import { ErrandItemPhotos } from "@/features/shared/ItemPhotos";
import { pesoFromCentavos as peso } from "@/features/shared/money";

type IncomingJobCardProps = {
  job: ErrandRow;
  /** F1.2 — the customer's name and track record; null until loaded or if hidden. */
  customer?: ErrandCustomer | null;
  remaining: number | null;
  acting: boolean;
  locked: boolean;
  /** This screen's main action: Accept is coral. */
  main?: boolean;
  /**
   * The rider already has a job in progress. One job at a time (the server allows one open errand per rider), so
   * Accept is off with the reason; Decline still works.
   */
  busy?: boolean;
  /** Why accepting or declining failed, shown above the buttons. */
  error?: string | null;
  onAccept: () => void;
  onDecline: () => void;
};

/** A customer picked this rider: countdown, details, Accept / Decline. */
export function IncomingJobCard({
  job,
  customer,
  remaining,
  acting,
  locked,
  main,
  busy = false,
  error,
  onAccept,
  onDecline,
}: IncomingJobCardProps) {
  // F9.1 (ADR-039): with a customer voucher, how the pay splits, before the rider accepts. A failed read shows no split.
  const [voucherCentavos, setVoucherCentavos] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void fetchRiderErrandDiscount(job.id).then((d) => {
      if (!cancelled) setVoucherCentavos(d === "error" ? 0 : d);
    });
    return () => {
      cancelled = true;
    };
  }, [job.id, job.deliveryFeeCentavos]);
  const split = riderSplitLabel(job.deliveryFeeCentavos + job.serviceFeeCentavos, voucherCentavos);

  const expired = remaining === 0;
  // Last minute: the timer turns red so it's noticed at a glance.
  const urgent = !expired && remaining != null && remaining <= 60;
  const isPadeliver = job.kind === "padeliver";
  // Only a rider-fronted Pabili has the rider pay the store (same rule as settlement).
  const fronts =
    doorGoodsCentavos({ kind: job.kind, settlementMode: job.settlementMode, goodsCentavos: job.estimatedGoodsCentavos }) > 0;

  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.top}>
        <StatusPill
          icon={expired ? "close-circle" : urgent ? "alarm-outline" : "timer-outline"}
          // Calm until the last minute: Accept stays the only coral thing on the card.
          tone={expired || urgent ? "danger" : "muted"}
          label={
            remaining == null
              ? "Waiting"
              : expired
                ? job.offerId
                  ? "Offer expired"
                  : "Window expired"
                : `${job.offerId ? "Offer" : "Confirm"} in ${formatCountdown(remaining)}`
          }
        />
        {/* What the rider earns: the card's one price, in a pill so it's found at a glance. */}
        <StatusPill
          size="lg"
          tone="success"
          label={`+${peso(riderJobPayCentavos(job))}`}
          accessibilityLabel={`You earn ${peso(riderJobPayCentavos(job))} after Norte's commission`}
        />
      </View>

      <Text style={styles.title} numberOfLines={3}>
        {job.description ?? (isPadeliver ? "Delivery request" : "Shop request")}
      </Text>
      {/* F2.1 — what the customer photographed (the item or their list), before the rider decides. */}
      {isPadeliver ? null : <ErrandItemPhotos errandId={job.id} />}

      <View style={{ gap: space.sm }}>
        <CustomerLine customer={customer} />
        {/* Money facts as pills: the budget, who pays the store, and the new-customer cap, read in one line. */}
        <View style={styles.facts}>
          {split ? (
            <StatusPill tone="success" icon="pricetag-outline" label={split} accessibilityLabel={`You get ${split}`} />
          ) : null}
          {isPadeliver ? (
            <StatusPill tone="success" icon="cube-outline" label="No cash to front" />
          ) : (
            <>
              <StatusPill
                tone="info"
                icon="wallet-outline"
                label={`Budget ${peso(job.estimatedGoodsCentavos)}`}
              />
              {fronts ? (
                <StatusPill tone="warning" icon="cash-outline" label="You front this" />
              ) : (
                <StatusPill tone="muted" icon="storefront-outline" label="Customer pays store" />
              )}
            </>
          )}
          {job.goodsCapCentavos != null ? (
            <StatusPill
              tone="warning"
              icon="alert-circle-outline"
              label={`New customer · max ${peso(job.goodsCapCentavos)}`}
              accessibilityLabel={newCustomerSpendLine(job.goodsCapCentavos)}
            />
          ) : null}
        </View>
        {split ? (
          <JobInfo icon="wallet-outline">
            {`Before Norte's ${peso(commissionOnDeliveryCentavos(job.deliveryFeeCentavos))} commission`}
          </JobInfo>
        ) : null}
        <JobInfo icon="location-outline">{job.dropoffLandmark}</JobInfo>
        {job.pickupHint ? (
          <JobInfo icon={isPadeliver ? "cube-outline" : "storefront-outline"}>{job.pickupHint}</JobInfo>
        ) : null}
      </View>

      {busy ? <Notice tone="info">Finish your current job before you accept another. You can decline this one.</Notice> : null}
      {error ? <Notice>{error}</Notice> : null}

      {/* Accept is the main action: twice as wide, on the thumb side. Decline
          is secondary and asks to confirm, so a slip can't lose the job. */}
      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          <KitButton variant="outline" label="Decline" onPress={onDecline} disabled={expired || locked} />
        </View>
        <View style={{ flex: 2 }}>
          <KitButton
            label="Accept"
            variant={main && !busy ? "accent" : "primary"}
            icon="checkmark"
            onPress={onAccept}
            loading={acting}
            disabled={expired || locked || busy}
          />
        </View>
      </View>

      {/* After the buttons: the request has a timer, so Accept comes first. */}
      <JobMap job={job} height={150} />
    </Card>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
  actions: {
    flexDirection: "row",
    gap: space.md,
    marginTop: space.xs,
  },
});
