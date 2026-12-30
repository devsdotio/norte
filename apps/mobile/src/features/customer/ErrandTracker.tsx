import {
  ErrandStatus,
  RequestKind,
  SettlementMode,
  centavosToPhp,
  customerCancelPath,
  customerDoorView,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  isChatOpen,
  type VoucherKind,
} from "@norte/shared";
import type React from "react";
import { StyleSheet, Text, View } from "react-native";

import { NorteArt, type ArtName } from "@/components/art";
import {
  Card,
  Icon,
  IconTile,
  KitButton,
  StepProgress,
  SummaryRow,
  color,
  space,
  type,
} from "@/components/kit";
import { MessageButton } from "@/features/chat/MessageButton";
import { ContactNorte } from "@/features/shared/ContactNorte";
import { ErrandItemPhotos } from "@/features/shared/ItemPhotos";
import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { ErrandRow } from "@/lib/errands";
import { useNow } from "@/lib/use-now";
import { discountLabel } from "@/lib/voucher-labels";

import { peso, statusLabel, trackStepFor, trackStepsFor } from "./catalog";
import { clock } from "./RiderPicker";
import { HandoffCodeCard } from "./HandoffCodeCard";
import { RiderLiveMap } from "./RiderLiveMap";

/** F5.3: the errand map (store, drop-off and, once on the way, the rider) from a rider's yes until delivery. */
const MAP_STATUSES: readonly ErrandStatus[] = [
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
];

/** The drawing beside each status; none while the rider list below has its own, or once cancelled. */
const STATUS_ART: Partial<Record<ErrandStatus, ArtName>> = {
  [ErrandStatus.AwaitingConfirm]: "iconFinding",
  [ErrandStatus.Confirmed]: "iconRider",
  [ErrandStatus.Purchasing]: "iconShop",
  [ErrandStatus.PickingUp]: "iconDelivery",
  [ErrandStatus.InTransit]: "tracking",
  [ErrandStatus.Delivered]: "delivered",
};

type ErrandTrackerProps = {
  errand: ErrandRow;
  receipt: ErrandReceiptRow | null;
  cancelling: boolean;
  onCancel: () => void;
  onOpenReceipt: () => void;
  /** Set when the rider's drop-off photo can be opened (ADR-031). */
  onOpenDropoffPhoto?: () => void;
  /** Shown right under the status card, e.g. the rating card once delivered (F7.3). */
  afterStatus?: React.ReactNode;
  /** ADR-050/051: the customer's handoff code and when the rider said "I'm here". */
  handoff?: { code: string | null; arrivedAt: string | null } | null;
  /** F9.1: the customer's voucher on this errand; Norte pays it, so it comes off the delivery fee at the door. */
  voucher?: { kind: VoucherKind; discountCentavos: number } | null;
  /** The rider's verified short name, once they accepted (ADR-045); null until known. */
  riderName?: string | null;
  /** F7.4: why it was cancelled (ops' reason, or the no-rider timeout); null when there is nothing to say. */
  cancelReason?: string | null;
};

/**
 * Electric Blue status card for the customer's errand (the inspo's "Delivery
 * Status"). The status updates live (F5.6); pull down to re-check by hand.
 */
export function ErrandTracker({
  errand,
  receipt,
  cancelling,
  onCancel,
  onOpenReceipt,
  onOpenDropoffPhoto,
  afterStatus,
  handoff,
  voucher,
  cancelReason,
  riderName,
}: ErrandTrackerProps) {
  const discount = Math.min(voucher?.discountCentavos ?? 0, errand.deliveryFeeCentavos);
  const deliveryDue = errand.deliveryFeeCentavos - discount;
  const goods = receipt ? receipt.goodsTotalCentavos : errand.estimatedGoodsCentavos;
  // Goods are due to the rider only when they fronted them (rider_settle_errand).
  const dueAtDoor = doorSettlementDueCentavos({
    goodsCentavos: doorGoodsCentavos({ kind: errand.kind, settlementMode: errand.settlementMode, goodsCentavos: goods }),
    deliveryFeeCentavos: deliveryDue,
    serviceFeeCentavos: errand.serviceFeeCentavos,
  });
  const canCancel = customerCancelPath(errand.status) != null;
  // F3.1 — Padeliver: no goods; the customer pays the delivery fee at the door.
  const isPadeliver = errand.kind === "padeliver";
  // F2.4 — the customer paid the store; the rider only collects the fees.
  const paysStore = errand.kind === RequestKind.Pabili && errand.settlementMode === SettlementMode.CustomerPaidSeller;
  const cancelled = errand.status === ErrandStatus.Cancelled;
  const delivered = errand.status === ErrandStatus.Delivered;
  const confirmBy = errand.status === ErrandStatus.AwaitingConfirm ? errand.confirmExpiresAt : null;
  // F7.4 — past the point the customer can cancel, a problem goes to Norte.
  const contactNorte = !canCancel && !cancelled && errand.status !== ErrandStatus.Delivered;
  const doorView = handoff ? customerDoorView(errand.status, handoff.arrivedAt, handoff.code != null) : "none";
  // At the door the card above shows the paying pigeon instead.
  const art = doorView === "at_door" ? undefined : STATUS_ART[errand.status];
  const doorGoods = doorGoodsCentavos({ kind: errand.kind, settlementMode: errand.settlementMode, goodsCentavos: goods });
  const payParts = [
    doorGoods > 0 ? `${peso(centavosToPhp(doorGoods))} items` : null,
    `${peso(centavosToPhp(deliveryDue))} delivery`,
    errand.serviceFeeCentavos > 0 ? `${peso(centavosToPhp(errand.serviceFeeCentavos))} service` : null,
  ].filter((part): part is string => part != null);
  const codeCard =
    doorView !== "none" && handoff ? (
      <HandoffCodeCard
        view={doorView}
        code={handoff.code}
        payLabel={peso(centavosToPhp(dueAtDoor))}
        payDetail={payParts.length > 1 ? payParts.join(" + ") : null}
      />
    ) : null;

  return (
    <View style={{ gap: space.md }}>
      {/* At the door, the code and the amount come first: it is the one thing the customer needs now. */}
      {doorView === "at_door" ? codeCard : null}
      <Card tone="blue" style={styles.tracker}>
        <View style={styles.head}>
          <View style={styles.headText}>
            <Text style={styles.kicker}>Errand status</Text>
            <Text accessibilityLiveRegion="polite" style={styles.status}>
              {doorView === "at_door" ? "At your door" : statusLabel(errand.status)}
            </Text>
            {riderName ? (
              <View style={styles.meta} accessible accessibilityLabel={`Your rider: ${riderName}`}>
                <Icon name="bicycle" size={14} color={color.white} />
                <Text style={styles.metaText} numberOfLines={1}>
                  {riderName}
                </Text>
              </View>
            ) : null}
            <View style={styles.meta}>
              <Icon name="location-outline" size={14} color={color.white} />
              <Text style={styles.metaText} numberOfLines={1}>
                {errand.dropoffLandmark}
              </Text>
            </View>
          </View>
          {art ? <NorteArt key={art} name={art} size={112} loop={art !== "delivered"} label="" /> : null}
        </View>
        {confirmBy ? <ConfirmCountdown expiresAt={confirmBy} /> : null}
        {cancelled && cancelReason ? (
          <Text style={[styles.metaText, { marginTop: space.md }]} accessibilityLiveRegion="polite">
            {cancelReason}
          </Text>
        ) : null}
        {cancelled ? null : (
          <View style={{ marginTop: space.xl }}>
            <StepProgress
              tone="blue"
              steps={trackStepsFor(errand.kind)}
              // Delivered: every step is done, the last one included.
              current={errand.status === ErrandStatus.Delivered ? trackStepsFor(errand.kind).length : trackStepFor(errand.status)}
            />
          </View>
        )}
      </Card>

      {MAP_STATUSES.includes(errand.status) && (errand.pickupPoint || errand.dropoffPoint) ? (
        <RiderLiveMap errand={errand} />
      ) : null}

      {afterStatus}
      {doorView === "code_row" ? codeCard : null}

      <Card>
        <View style={styles.itemRow}>
          <IconTile icon={isPadeliver ? "cube-outline" : "basket-outline"} />
          <Text style={styles.item} numberOfLines={2}>
            {errand.description ?? (isPadeliver ? "Delivery" : "Shop")}
          </Text>
        </View>
        {isPadeliver ? null : <ErrandItemPhotos errandId={errand.id} title="Your photos" />}
        <View style={styles.divider} />
        {isPadeliver ? null : paysStore ? (
          <SummaryRow icon="basket-outline" label="Items" value="You pay the store" />
        ) : (
          <SummaryRow
            icon="basket-outline"
            label={receipt ? "Goods (receipt)" : "Estimated goods"}
            value={peso(centavosToPhp(goods))}
          />
        )}
        <SummaryRow icon="bicycle-outline" label="Delivery" value={peso(centavosToPhp(errand.deliveryFeeCentavos))} />
        {discount > 0 ? (
          <SummaryRow icon="pricetag-outline" saving label={discountLabel(voucher?.kind ?? null)} value={`−${peso(centavosToPhp(discount))}`} />
        ) : null}
        {errand.serviceFeeCentavos > 0 ? (
          <SummaryRow icon="add-circle-outline" label="Service fee" value={peso(centavosToPhp(errand.serviceFeeCentavos))} />
        ) : null}
        <SummaryRow
          icon="cash-outline"
          strong
          label={delivered ? "Paid at the door" : !cancelled && (receipt || paysStore) ? "Pay at the door" : "Estimated total"}
          value={peso(centavosToPhp(dueAtDoor))}
        />

        {isChatOpen(errand.status) ? (
          <View style={{ marginTop: space.lg }}>
            <MessageButton errandId={errand.id} />
          </View>
        ) : null}
        {receipt || canCancel || onOpenDropoffPhoto ? (
          <View style={styles.actions}>
            {receipt ? (
              <KitButton
                flex
                variant="outline"
                icon="receipt-outline"
                label="Receipt"
                onPress={onOpenReceipt}
              />
            ) : null}
            {onOpenDropoffPhoto ? (
              <KitButton
                flex
                variant="outline"
                icon="image-outline"
                label="Drop-off photo"
                onPress={onOpenDropoffPhoto}
              />
            ) : null}
            {canCancel ? (
              <KitButton
                flex
                variant="outline"
                icon="close-circle-outline"
                label="Cancel errand"
                onPress={onCancel}
                loading={cancelling}
              />
            ) : null}
          </View>
        ) : null}
        {contactNorte ? <ContactNorte /> : null}
      </Card>
    </View>
  );
}

/** How long the picked rider still has to accept. After it runs out the errand comes back to "Pick a rider". */
function ConfirmCountdown({ expiresAt }: { expiresAt: string }) {
  const left = Math.max(0, Math.ceil((Date.parse(expiresAt) - useNow(true)) / 1000));
  return (
    <Text style={[styles.metaText, { marginTop: space.md }]}>
      {left > 0
        ? `They have ${clock(left)} left to accept. If they can't, you pick another rider.`
        : "Time's up. You can pick another rider in a moment."}
    </Text>
  );
}

const styles = StyleSheet.create({
  tracker: {
    padding: space.xl,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  headText: {
    flex: 1,
    minWidth: 0,
  },
  kicker: {
    ...type.caption,
    // White on Electric Blue (~5:1); the graphite greys are too faint here.
    color: color.white,
  },
  status: {
    ...type.title,
    color: color.white,
    marginTop: space.xs,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    marginTop: space.sm,
  },
  metaText: {
    ...type.caption,
    color: color.white,
    flex: 1,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  item: {
    ...type.label,
    flex: 1,
    color: color.text,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.border,
    marginVertical: space.md,
  },
  actions: {
    flexDirection: "row",
    gap: space.sm,
    marginTop: space.lg,
  },
});
