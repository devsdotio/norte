import { ErrandStatus, centavosToPhp } from "@norte/shared";
import { ScrollView, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  BottomBar,
  Card,
  Chip,
  HeaderBadge,
  KitButton,
  Notice,
  Section,
  TextField,
  color,
  space,
} from "@/components/kit";
import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { ErrandRow, NearbyRider, PabiliCategory } from "@/lib/errands";

import { CATEGORIES, peso } from "./catalog";
import { DeliverySection, type DeliverySectionProps } from "./DeliverySection";
import { ErrandTracker } from "./ErrandTracker";
import { RiderPicker } from "./RiderPicker";

const ACTIVE_STATUSES: ErrandStatus[] = [
  ErrandStatus.AwaitingRider,
  ErrandStatus.AwaitingConfirm,
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
];

export type CustomerHomeViewProps = {
  /** Shows a Back button in the header (request opened from Home or a store). */
  onBack?: () => void;
  form: {
    description: string;
    onDescription: (v: string) => void;
    category: PabiliCategory;
    onCategory: (v: PabiliCategory) => void;
    budget: string;
    onBudget: (v: string) => void;
    dropoff: string;
    onDropoff: (v: string) => void;
    pickupHint: string;
    onPickupHint: (v: string) => void;
  };
  /** Pins and the quoted fee (F3.3). */
  delivery: DeliverySectionProps;
  errand: ErrandRow | null;
  receipt: ErrandReceiptRow | null;
  riders: NearbyRider[] | null;
  matching: boolean;
  selectingId: string | null;
  busy: boolean;
  refreshing: boolean;
  error: string | null;
  riderError: string | null;
  onCreate: () => void;
  onRefreshStatus: () => void;
  /** F5.6 — cancel before the rider starts shopping. */
  cancelling: boolean;
  onCancelErrand: () => void;
  onOpenReceipt: () => void;
  onOpenDropoffPhoto?: () => void;
  onSelectRider: (riderId: string) => void;
  onReloadRiders: () => void;
};

/** Customer home, layout only. The screen in app/(customer) owns the data. */
export function CustomerHomeView(p: CustomerHomeViewProps) {
  const { form } = p;
  const budgetPhp = Number.parseFloat(form.budget.replace(/,/g, ""));
  const quote = p.delivery.quote;
  const feePhp = quote ? centavosToPhp(quote.feeCentavos) : null;
  const hasBudget = Number.isFinite(budgetPhp) && budgetPhp > 0;
  // Total = budget + the quoted fee; nothing is guessed before the server prices it.
  const estimate =
    feePhp == null
      ? undefined
      : quote?.fareBasis === "rider_store_dropoff"
        ? `+ from ${peso(feePhp)}`
        : hasBudget
          ? peso(budgetPhp + feePhp)
          : `+ ${peso(feePhp)} delivery`;
  const hasActive = p.errand != null && ACTIVE_STATUSES.includes(p.errand.status);

  return (
    <AppScreen
      stickyColor={color.blue}
      refreshing={p.refreshing}
      onRefresh={p.errand ? p.onRefreshStatus : undefined}
      header={
        <AppHeader
          tone="blue"
          eyebrow="Pabili · Bogo City"
          title="What do you need?"
          onBack={p.onBack}
          right={
            hasActive ? (
              <HeaderBadge icon="bag-handle-outline" label="1" accessibilityLabel="1 active errand" />
            ) : undefined
          }
        >
          <TextField
            icon="search"
            value={form.description}
            onChangeText={form.onDescription}
            placeholder="e.g. 2 kg rice, 1 dozen eggs"
            accessibilityLabel="What to buy"
            multiline
          />
        </AppHeader>
      }
      bottomBar={
        <BottomBar>
          <KitButton variant="accent" label="Create request" trailing={estimate} onPress={p.onCreate} loading={p.busy} />
        </BottomBar>
      }
    >
      {p.error ? <Notice key="error">{p.error}</Notice> : null}
      {p.riderError ? <Notice key="rider-error">{p.riderError}</Notice> : null}

      {p.errand ? (
        <Section key="errand" title="Your errand">
          <ErrandTracker
            errand={p.errand}
            receipt={p.receipt}
            cancelling={p.cancelling}
            onCancel={p.onCancelErrand}
            onOpenReceipt={p.onOpenReceipt}
            onOpenDropoffPhoto={p.onOpenDropoffPhoto}
          />
        </Section>
      ) : null}

      {p.errand?.status === ErrandStatus.AwaitingRider ? (
        <Section key="riders" title="Pick a rider" hint="Online nearby, verified, and able to front your budget.">
          <RiderPicker
            riders={p.riders}
            matching={p.matching}
            selectingId={p.selectingId}
            onSelect={p.onSelectRider}
            onRefresh={p.onReloadRiders}
          />
        </Section>
      ) : null}

      <Section key="category" title="Category">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: space.sm, paddingRight: space.xl, paddingVertical: space.xs }}
          style={{ marginHorizontal: -space.xl, paddingLeft: space.xl }}
          accessibilityRole="radiogroup"
        >
          {CATEGORIES.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              icon={option.icon}
              selected={option.value === form.category}
              onPress={() => form.onCategory(option.value)}
            />
          ))}
        </ScrollView>
      </Section>

      <Section key="delivery" title="Delivery" hint="The fee is worked out from your pins and fixed when you order.">
        <DeliverySection {...p.delivery} />
      </Section>

      <Section key="details" title="Details">
        <Card>
          <View style={{ gap: space.lg }}>
            <TextField
              label="Estimated budget"
              prefix="₱"
              keyboardType="decimal-pad"
              value={form.budget}
              onChangeText={form.onBudget}
              placeholder="850"
              hint="Your rider fronts this and you pay the receipt total at the door."
            />
            <TextField
              label="Drop-off landmark"
              icon="location-outline"
              value={form.dropoff}
              onChangeText={form.onDropoff}
              placeholder="e.g. blue gate near Bogo Plaza"
              hint="Helps your rider find the exact door."
            />
            <TextField
              label="Store name (optional)"
              icon="storefront-outline"
              value={form.pickupHint}
              onChangeText={form.onPickupHint}
              placeholder="e.g. Gaisano Bogo grocery"
            />
          </View>
        </Card>
      </Section>

    </AppScreen>
  );
}
