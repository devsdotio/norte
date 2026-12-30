import { PHASE1_BOGO, centavosToPhp, formatDistance, type LatLng } from "@norte/shared";
import { useMemo } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { Card, Icon, IconTile, KitButton, ListRow, OptionCard, SummaryRow, color, radius, space, type } from "@/components/kit";
import type { DeliveryQuote } from "@/lib/delivery-quote";
import type { MapPin } from "@/features/map/map-html";
import { NorteMap } from "@/features/map/NorteMap";

import { peso } from "./catalog";
import { discountLabel } from "@/lib/vouchers";

export type StoreMode = "any" | "pin";

export type DeliverySectionProps = {
  dropoffPin: LatLng | null;
  storeMode: StoreMode;
  storePin: LatLng | null;
  onStoreMode: (mode: StoreMode) => void;
  onPickDropoff: () => void;
  onPickStore: () => void;
  quote: DeliveryQuote | null;
  quoting: boolean;
  quoteError: string | null;
  onRetryQuote: () => void;
  /** Padeliver: a pickup pin is required and there is no store choice (F3.1). */
  padeliver?: boolean;
};

/** Drop-off and store pins, a small map of them, and the server's fee (F3.3). */
export function DeliverySection(p: DeliverySectionProps) {
  const pins = useMemo<MapPin[]>(() => {
    const list: MapPin[] = [];
    if (p.dropoffPin) list.push({ id: "dropoff", kind: "dropoff", ...p.dropoffPin });
    if (p.storeMode === "pin" && p.storePin) list.push({ id: "store", kind: "pickup", ...p.storePin });
    return list;
  }, [p.dropoffPin, p.storeMode, p.storePin]);

  const pickupRow =
    p.storeMode === "pin" ? (
      <ListRow
        icon={p.padeliver ? "cube" : "storefront"}
        label={p.padeliver ? (p.storePin ? "Pickup pinned" : "Pin the pickup") : p.storePin ? "Store pinned" : "Pin the store"}
        detail={
          p.storePin ? "Tap to move the pin" : p.padeliver ? "Where your rider picks it up" : "Where your rider buys"
        }
        onPress={p.onPickStore}
      />
    ) : null;

  return (
    <Card>
      <View style={{ gap: space.md }}>
        {/* Pickup before drop-off: the order the rider goes in. */}
        {p.padeliver ? pickupRow : null}
        <ListRow
          icon="location"
          iconTone="coral"
          label={p.dropoffPin ? "Drop-off pinned" : "Pin your drop-off"}
          detail={p.dropoffPin ? "Tap to move the pin" : "Needed to work out the delivery fee"}
          onPress={p.onPickDropoff}
        />

        {p.padeliver ? null : (
        <View style={styles.storeChoice} accessibilityRole="radiogroup">
          <OptionCard
            icon="storefront-outline"
            title="Any nearby store"
            detail="Your rider picks a store near you"
            selected={p.storeMode === "any"}
            onPress={() => p.onStoreMode("any")}
          />
          <OptionCard
            icon="pin-outline"
            title="Pin the store"
            detail="Choose exactly where your rider buys"
            selected={p.storeMode === "pin"}
            onPress={() => p.onStoreMode("pin")}
          />
        </View>
        )}

        {p.padeliver ? null : pickupRow}

        {pins.length > 0 ? (
          <NorteMap
            initialCenter={pins[0] ?? PHASE1_BOGO.mapCenter}
            initialZoom={PHASE1_BOGO.mapZoom}
            interactive={false}
            pins={pins}
            fitPins
            style={styles.preview}
            accessibilityLabel="Map of your pins"
          />
        ) : null}

        <FeeLine {...p} />
      </View>
    </Card>
  );
}

/** The server's fee for the current pins, or why there isn't one yet. Also used by the order stepper's store step. */
export function FeeLine(p: DeliverySectionProps) {
  // The drop-off row already says the pin is needed for the fee.
  if (!p.dropoffPin) return null;
  if (p.storeMode === "pin" && !p.storePin) {
    return <Text style={styles.muted}>{p.padeliver ? "Pin the pickup" : "Pin the store"} to see the delivery fee.</Text>;
  }
  if (p.quoting) {
    return (
      <View style={styles.loadingRow} accessibilityLiveRegion="polite">
        <ActivityIndicator color={color.blue} />
        <Text style={styles.muted}>Working out the delivery fee…</Text>
      </View>
    );
  }
  if (p.quoteError) {
    return (
      <View style={{ gap: space.sm }}>
        <Text style={styles.error} accessibilityRole="alert">
          {p.quoteError}
        </Text>
        <KitButton variant="outline" icon="refresh" label="Try again" onPress={p.onRetryQuote} />
      </View>
    );
  }
  if (!p.quote) return null;

  const fee = peso(centavosToPhp(p.quote.feeCentavos));
  const distance = p.quote.distanceMeters != null ? `${formatDistance(p.quote.distanceMeters)} · ` : "";
  return (
    <View style={styles.feeBox} accessibilityLiveRegion="polite">
      <View style={styles.feeRow}>
        <IconTile icon="bicycle" tone="white" />
        <Text style={[styles.feeLabel, { flex: 1 }]}>Delivery fee</Text>
        <Text style={styles.feeValue}>
          {p.quote.fareBasis === "rider_store_dropoff" ? `from ${fee}` : fee}
        </Text>
      </View>
      {p.quote.discountCentavos > 0 ? (
        <SummaryRow
          icon="pricetag-outline"
          saving
          label={discountLabel(p.quote.voucherKind)}
          value={`−${peso(centavosToPhp(p.quote.discountCentavos))}`}
        />
      ) : null}
      {p.quote.serviceFeeCentavos > 0 ? (
        <SummaryRow icon="add-circle-outline" label="Service fee" value={peso(centavosToPhp(p.quote.serviceFeeCentavos))} />
      ) : null}
      <View style={styles.noteRow}>
        <Icon
          name={p.quote.fareBasis === "rider_store_dropoff" ? "information-circle-outline" : "lock-closed-outline"}
          size={16}
          color={color.textMuted}
        />
        <Text style={styles.muted}>
          {p.quote.fareBasis === "rider_store_dropoff"
            ? `${distance}plus each rider's distance to the ${p.padeliver ? "pickup" : "store"}. You'll see each rider's fee before you pick.`
            : p.quote.distanceMeters != null
              ? `${distance}${p.padeliver ? "pickup" : "store"} to your drop-off. Fixed once you order.`
              : "Any nearby store. Fixed once you order."}
        </Text>
      </View>
      {p.quote.serviceFeeCentavos > 0 ? (
        <Text style={styles.muted}>The service fee is for your budget and goes to your rider.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  storeChoice: { gap: space.md },
  preview: { height: 160, borderRadius: radius.md },
  feeBox: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: color.lavenderSoft,
  },
  feeRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  noteRow: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  feeLabel: { ...type.label, color: color.text },
  feeValue: { ...type.section, color: color.text },
  muted: { ...type.caption, color: color.textMuted, flexShrink: 1 },
  error: { ...type.caption, color: color.danger },
});
