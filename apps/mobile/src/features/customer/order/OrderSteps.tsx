import {
  PHASE1_BOGO,
  RequestKind,
  SettlementMode,
  centavosToPhp,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  orderDescription,
  phpToCentavos,
  recentOrderLabel,
  type LatLng,
  type RecentOrder,
} from "@norte/shared";
import { useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import {
  Card,
  Chip,
  Icon,
  KitButton,
  ListRow,
  Notice,
  OptionCard,
  Section,
  SummaryRow,
  TextField,
  color,
  radius,
  space,
  type,
} from "@/components/kit";
import type { MapPin } from "@/features/map/map-html";
import { NorteMap } from "@/features/map/NorteMap";
import { ItemPhotoThumb } from "@/features/shared/ItemPhotos";
import type { PabiliPaymentChoice } from "@/lib/customer-trust";
import type { PabiliCategory } from "@/lib/errands";

import { CATEGORIES, peso } from "../catalog";
import { FeeLine, type DeliverySectionProps } from "../DeliverySection";
import { PromoCodeField } from "../PromoCodeField";
import { StorePicker } from "@/features/stores/StorePicker";
import type { StoreDirectory } from "@/features/stores/use-store-directory";
import type { DirectoryStore } from "@/lib/stores";
import { discountLabel } from "@/lib/vouchers";
import { parseBudgetPhp, type OrderStep } from "./order-steps";

/* Step bodies of the Pabili order stepper (spec 2026-12-19-pabili-flow-v3, §1). Layout only: the screen owns the data. */

/** An error shown under its field, which scrolls into view (TextField). */
export type FieldError = { error: string; revealOn: unknown };

// ── Step 1: what to buy ──────────────────────────────────────────────────────

/** A photo of what to buy on this order (F2.1), uploading in the background from the moment it is added. */
export type DraftItemPhoto = { id: string; uri: string; status: "uploading" | "done" | "failed" };

export type ItemPhotosProps = {
  list: DraftItemPhoto[];
  onAdd: (source: "camera" | "library") => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  /** PHASE1_BOGO.itemPhotosMax */
  max: number;
};

export type ItemsStepProps = {
  photos: ItemPhotosProps;
  recent: RecentOrder[];
  onRecent: (order: RecentOrder) => void;
  category: PabiliCategory;
  onCategory: (v: PabiliCategory) => void;
  budget: string;
  onBudget: (v: string) => void;
  budgetPresets: number[];
  budgetHint: string;
  budgetError?: FieldError;
};

export function ItemsStep(p: ItemsStepProps) {
  const budgetPhp = parseBudgetPhp(p.budget);
  return (
    <View style={styles.step}>
      {p.recent.length > 0 ? (
        <Section key="recent" title="Order again" hint="Your recent orders on this phone. Tap one to fill it in.">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.bleed}
            contentContainerStyle={styles.chipRow}
          >
            {p.recent.map((order) => (
              <Chip
                key={`${order.orderedAt}-${order.description}`}
                icon="refresh"
                label={`${recentOrderLabel(order)} · ${peso(order.budgetPhp)}`}
                selected={false}
                onPress={() => p.onRecent(order)}
              />
            ))}
          </ScrollView>
        </Section>
      ) : null}

      <Section
        key="photos"
        title="Add a photo"
        hint={`Optional. The item, a shelf, or your handwritten list. Up to ${p.photos.max}.`}
      >
        <ItemPhotoPicker {...p.photos} />
      </Section>

      <Section key="budget" title="Budget for the items">
        <Card>
          <View style={{ gap: space.md }}>
            <TextField
              label="Estimated budget"
              testID="request-budget"
              prefix="₱"
              keyboardType="decimal-pad"
              value={p.budget}
              onChangeText={p.onBudget}
              placeholder="850"
              hint={p.budgetHint}
              {...p.budgetError}
            />
            {p.budgetPresets.length > 0 ? (
              <View style={styles.wrapRow} accessibilityLabel="Quick budget">
                {p.budgetPresets.map((php) => (
                  <Chip key={php} label={peso(php)} selected={budgetPhp === php} onPress={() => p.onBudget(String(php))} />
                ))}
              </View>
            ) : null}
          </View>
        </Card>
      </Section>

      <Section key="category" title="Category" hint="We guess it from what you type. Change it if it's wrong.">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.bleed}
          contentContainerStyle={styles.chipRow}
          accessibilityRole="radiogroup"
        >
          {CATEGORIES.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              icon={option.icon}
              selected={option.value === p.category}
              onPress={() => p.onCategory(option.value)}
            />
          ))}
        </ScrollView>
      </Section>
    </View>
  );
}

/** Thumbnails of the photos added so far, then one tap for the camera and one for the gallery. */
function ItemPhotoPicker(p: ItemPhotosProps) {
  const full = p.list.length >= p.max;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.bleed}
      contentContainerStyle={styles.photoRow}
    >
      {p.list.map((photo, i) => (
        <ItemPhotoThumb
          key={photo.id}
          source={{ uri: photo.uri }}
          label={`Photo ${i + 1}`}
          uploading={photo.status === "uploading"}
          failed={photo.status === "failed"}
          onRemove={() => p.onRemove(photo.id)}
          onRetry={() => p.onRetry(photo.id)}
        />
      ))}
      {full ? null : (
        <>
          <PhotoTile icon="camera-outline" label="Camera" testID="item-photo-camera" onPress={() => p.onAdd("camera")} />
          <PhotoTile icon="images-outline" label="Gallery" testID="item-photo-gallery" onPress={() => p.onAdd("library")} />
        </>
      )}
    </ScrollView>
  );
}

function PhotoTile({
  icon,
  label,
  testID,
  onPress,
}: {
  icon: "camera-outline" | "images-outline";
  label: string;
  testID: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label === "Camera" ? "Take a photo of what to buy" : "Choose a photo from your gallery"}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.photoTile, pressed && { opacity: 0.6 }]}
    >
      <Icon name={icon} size={22} color={color.blue} />
      <Text style={styles.photoTileText}>{label}</Text>
    </Pressable>
  );
}

// ── Step 2: drop-off ─────────────────────────────────────────────────────────

export type DropoffSource = "saved" | "here" | "map";

export type DropoffStepProps = {
  /** The saved place's label ("Home · Brgy. Cogon"), or null when there is none. */
  savedLabel: string | null;
  /** The saved place has no pin yet: tapping it opens the map. */
  savedNeedsPin: boolean;
  source: DropoffSource | null;
  dropoffPin: LatLng | null;
  onSaved: () => void;
  onHere: () => void;
  locating: boolean;
  onMap: () => void;
  landmark: string;
  onLandmark: (v: string) => void;
  landmarkError?: FieldError;
};

export function DropoffStep(p: DropoffStepProps) {
  const pins = useMemo<MapPin[]>(
    () => (p.dropoffPin ? [{ id: "dropoff", kind: "dropoff", ...p.dropoffPin }] : []),
    [p.dropoffPin],
  );
  return (
    <View style={styles.step}>
      <Section key="where" title="Bring it to">
        <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
          {p.savedLabel ? (
            <OptionCard
              icon="home-outline"
              title="My saved place"
              detail={p.savedNeedsPin && p.source !== "saved" ? `${p.savedLabel}. Tap to pin it on the map` : p.savedLabel}
              selected={p.source === "saved"}
              onPress={p.onSaved}
            />
          ) : null}
          <OptionCard
            icon="navigate-outline"
            title="Where I am now"
            detail={p.locating ? "Finding you…" : p.source === "here" ? "Pinned where you are" : "Use this phone's location"}
            selected={p.source === "here"}
            onPress={p.onHere}
          />
          <OptionCard
            icon="map-outline"
            title="Choose on the map"
            detail={p.source === "map" ? "Pinned. Tap to move the pin" : "Drop a pin where we should go"}
            selected={p.source === "map"}
            onPress={p.onMap}
          />
        </View>
      </Section>

      {pins.length > 0 ? (
        <NorteMap
          key="map"
          initialCenter={pins[0] ?? PHASE1_BOGO.mapCenter}
          initialZoom={PHASE1_BOGO.mapZoom}
          interactive={false}
          pins={pins}
          fitPins
          style={styles.preview}
          accessibilityLabel="Map of your drop-off pin"
        />
      ) : null}

      <Section key="landmark" title="Note for the rider">
        <Card>
          <TextField
            label="Drop-off landmark"
            testID="request-dropoff-landmark"
            icon="location-outline"
            value={p.landmark}
            onChangeText={p.onLandmark}
            placeholder="e.g. blue gate near Bogo Plaza"
            hint="Helps your rider find the exact door."
            {...p.landmarkError}
          />
        </Card>
      </Section>
    </View>
  );
}

// ── Step 3: store and payment ────────────────────────────────────────────────

export type StoreStepProps = {
  delivery: DeliverySectionProps;
  storeName: string;
  onStoreName: (v: string) => void;
  /**
   * F2.7 — pick from the store directory. `own`: the customer chose to pin a store that isn't listed.
   * Absent: only the hand-dropped pin and name.
   */
  store?: {
    directory: StoreDirectory;
    picked: DirectoryStore | null;
    own: boolean;
    onPick: (store: DirectoryStore) => void;
    onClear: () => void;
    onPinOwn: () => void;
    onBackToList: () => void;
  } | null;
  payment: { choice: PabiliPaymentChoice; onChoice: (v: PabiliPaymentChoice) => void } | null;
  /** Why the customer pays the store here (over the new-customer limit), or null. */
  payStoreNote: string | null;
};

export function StoreStep(p: StoreStepProps) {
  const d = p.delivery;
  return (
    <View style={styles.step}>
      {p.payStoreNote ? <Notice key="pay-store" tone="info">{`${p.payStoreNote} Choose which store.`}</Notice> : null}
      <Section key="store" title="Store">
        <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
          <OptionCard
            icon="storefront-outline"
            title="Rider picks the store"
            detail="Kahit saan, basta tama ang item"
            selected={d.storeMode === "any"}
            onPress={() => d.onStoreMode("any")}
          />
          <OptionCard
            icon="pin-outline"
            title="I have a store in mind"
            detail="Pin exactly where your rider buys"
            selected={d.storeMode === "pin"}
            onPress={() => d.onStoreMode("pin")}
          />
        </View>
      </Section>

      {d.storeMode === "pin" && p.store && !p.store.own ? (
        <StorePicker
          key="store-list"
          directory={p.store.directory}
          picked={p.store.picked}
          onPick={p.store.onPick}
          onClear={p.store.onClear}
          onPinOwn={p.store.onPinOwn}
        />
      ) : d.storeMode === "pin" ? (
        <Card key="store-pin">
          <View style={{ gap: space.md }}>
            <ListRow
              icon="storefront"
              label={d.storePin ? "Store pinned" : "Pin the store"}
              detail={d.storePin ? "Tap to move the pin" : "Where your rider buys"}
              onPress={d.onPickStore}
              divider={false}
            />
            <TextField
              label="Store name (optional)"
              icon="storefront-outline"
              value={p.storeName}
              onChangeText={p.onStoreName}
              placeholder="e.g. Gaisano Bogo grocery"
              hint={p.store ? "Named stores are added to your list for next time." : undefined}
            />
            {p.store ? (
              <KitButton variant="outline" icon="list" label="Pick from the store list" onPress={p.store.onBackToList} />
            ) : null}
          </View>
        </Card>
      ) : null}

      <Card key="fee">
        <FeeLine {...d} />
      </Card>

      {p.payment ? (
        <Section key="payment" title="Paying for the items">
          <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
            <OptionCard
              icon="cash-outline"
              title="Rider pays, I pay the rider"
              detail="Your rider buys the items. You pay the receipt total at the door."
              selected={p.payment.choice === SettlementMode.RiderFrontsCod}
              onPress={() => p.payment?.onChoice(SettlementMode.RiderFrontsCod)}
            />
            <OptionCard
              icon="storefront-outline"
              title="I'll pay the store myself"
              detail="You pay the store directly. Your rider picks up the items and delivers them."
              selected={p.payment.choice === SettlementMode.CustomerPaidSeller}
              onPress={() => p.payment?.onChoice(SettlementMode.CustomerPaidSeller)}
            />
          </View>
        </Section>
      ) : null}
    </View>
  );
}

// ── Step 4: review ───────────────────────────────────────────────────────────

export type ReviewStepProps = {
  description: string;
  /** Uploaded photos of what to buy (local copies, shown as thumbnails). */
  photos: DraftItemPhoto[];
  categoryLabel: string;
  budget: string;
  landmark: string;
  storeMode: "any" | "pin";
  storeName: string;
  paymentChoice: PabiliPaymentChoice;
  delivery: DeliverySectionProps;
  onEdit: (step: OrderStep) => void;
};

export function ReviewStep(p: ReviewStepProps) {
  const budgetPhp = parseBudgetPhp(p.budget);
  const paysStore = p.paymentChoice === SettlementMode.CustomerPaidSeller;
  // The whole row is the button (a big target); "Edit" is a label on it, not a second button inside it.
  const editWord = <Text style={styles.editWord}>Edit</Text>;
  return (
    <View style={styles.step}>
      <Section key="order" title="Your order">
        <Card flush>
          <ListRow
            icon="bag-handle-outline"
            label={orderDescription(p.description, p.photos.length)}
            detail={[
              budgetPhp != null ? `Budget ${peso(budgetPhp)}` : "No budget yet",
              p.categoryLabel,
              p.photos.length > 0 ? (p.photos.length === 1 ? "1 photo" : `${p.photos.length} photos`) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            right={editWord}
            onPress={() => p.onEdit(0)}
            accessibilityHint="Change the items or budget"
          />
          <ListRow
            icon="location-outline"
            label={p.landmark.trim() || "Drop-off"}
            detail="Drop-off"
            right={editWord}
            onPress={() => p.onEdit(1)}
            accessibilityHint="Change where we bring it"
          />
          <ListRow
            icon="storefront-outline"
            label={p.storeMode === "any" ? "Rider picks the store" : p.storeName.trim() || "Your pinned store"}
            detail="Store"
            right={editWord}
            onPress={() => p.onEdit(2)}
            accessibilityHint="Change the store"
          />
          <ListRow
            icon={paysStore ? "storefront-outline" : "cash-outline"}
            label={paysStore ? "I'll pay the store myself" : "Pay the rider at the door"}
            detail="Payment"
            right={editWord}
            onPress={() => p.onEdit(2)}
            accessibilityHint="Change how you pay for the items"
            divider={false}
          />
        </Card>
      </Section>

      {p.photos.length > 0 ? (
        <Section key="photos" title="Your photos" hint="Your rider sees these before accepting.">
          <View style={styles.photoRowStatic}>
            {p.photos.map((photo, i) => (
              <ItemPhotoThumb
                key={photo.id}
                source={{ uri: photo.uri }}
                label={`Photo ${i + 1}`}
                uploading={photo.status === "uploading"}
                failed={photo.status === "failed"}
              />
            ))}
          </View>
        </Section>
      ) : null}

      <Section key="total" title="What you pay">
        <Card>
          <ReviewTotals budgetPhp={budgetPhp} paysStore={paysStore} delivery={p.delivery} />
        </Card>
      </Section>

      <Section key="promo" title="Have a promo code?">
        <Card>
          <PromoCodeField onApplied={p.delivery.onRetryQuote} />
        </Card>
      </Section>
    </View>
  );
}

/** The sum the customer reads in one glance (UX rule 5): items + delivery + service = at most. */
function ReviewTotals({
  budgetPhp,
  paysStore,
  delivery,
}: {
  budgetPhp: number | null;
  paysStore: boolean;
  delivery: DeliverySectionProps;
}) {
  const quote = delivery.quote;
  if (delivery.quoting || (!quote && !delivery.quoteError)) {
    return (
      <View style={styles.loadingRow} accessibilityLiveRegion="polite">
        <ActivityIndicator color={color.coral} />
        <Text style={styles.muted}>Working out the delivery fee…</Text>
      </View>
    );
  }
  if (!quote) {
    return (
      <View style={{ gap: space.sm }}>
        <Text style={styles.error} accessibilityRole="alert">
          {delivery.quoteError}
        </Text>
        <KitButton variant="outline" icon="refresh" label="Try again" onPress={delivery.onRetryQuote} />
      </View>
    );
  }
  const riderBasis = quote.fareBasis === "rider_store_dropoff";
  const goodsCentavos =
    budgetPhp == null
      ? 0
      : doorGoodsCentavos({
          kind: RequestKind.Pabili,
          settlementMode: paysStore ? SettlementMode.CustomerPaidSeller : SettlementMode.RiderFrontsCod,
          goodsCentavos: phpToCentavos(budgetPhp),
        });
  const total = doorSettlementDueCentavos({
    goodsCentavos,
    // F9.1: the voucher comes off the delivery fee only; the server already chose it.
    deliveryFeeCentavos: quote.feeCentavos - quote.discountCentavos,
    serviceFeeCentavos: quote.serviceFeeCentavos,
  });
  return (
    <View style={{ gap: space.xs }} accessibilityLiveRegion="polite">
      <SummaryRow
        icon="basket-outline"
        label={paysStore ? "Items (you pay the store)" : "Items, up to"}
        value={paysStore ? "—" : peso(budgetPhp ?? 0)}
      />
      <SummaryRow
        icon="bicycle-outline"
        label="Delivery"
        value={riderBasis ? `from ${peso(centavosToPhp(quote.feeCentavos))}` : peso(centavosToPhp(quote.feeCentavos))}
      />
      {quote.discountCentavos > 0 ? (
        <SummaryRow icon="pricetag-outline" saving label={discountLabel(quote.voucherKind)} value={`−${peso(centavosToPhp(quote.discountCentavos))}`} />
      ) : null}
      {quote.serviceFeeCentavos > 0 ? (
        <SummaryRow icon="add-circle-outline" label="Service fee" value={peso(centavosToPhp(quote.serviceFeeCentavos))} />
      ) : null}
      <View style={styles.rule} />
      <SummaryRow icon="cash-outline" strong label={riderBasis ? "Estimated total, from" : "Estimated total"} value={peso(centavosToPhp(total))} />
      <Text style={styles.muted}>
        {riderBasis
          ? "Each rider's delivery fee shows before you pick one."
          : paysStore
            ? "Paid to your rider at the door. The fee is fixed once you order."
            : "You pay the real receipt total. If it's well over your budget, your rider asks you first. The fee is fixed once you order."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // The same gap AppScreen puts between its sections.
  step: { gap: space.xxl },
  bleed: { marginHorizontal: -space.xl, paddingLeft: space.xl },
  chipRow: { gap: space.sm, paddingRight: space.xl, paddingVertical: space.xs },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  preview: { height: 160, borderRadius: radius.md },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.border, marginVertical: space.xs },
  muted: { ...type.caption, color: color.textMuted, flexShrink: 1 },
  error: { ...type.caption, color: color.danger },
  editWord: { ...type.label, color: color.blue },
  // Room above and right for each thumbnail's remove button.
  photoRow: { gap: space.sm, paddingRight: space.xl, paddingTop: 8, paddingBottom: space.xs },
  photoRowStatic: { flexDirection: "row", gap: space.sm },
  photoTile: {
    width: 72,
    height: 72,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: color.blue,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  photoTileText: { ...type.caption, color: color.blue },
});
