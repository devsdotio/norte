import {
  ErrandStatus,
  RequestKind,
  SELLER_PROOF_NOTE_MAX_CHARS,
  SettlementMode,
  centavosToPhp,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  phpToCentavos,
  type ProblemReportInput,
  type RecentOrder,
  type VoucherKind,
} from "@norte/shared";
import { useEffect, useState } from "react";
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  BottomBar,
  Card,
  Chip,
  EmptyState,
  HeaderBadge,
  Icon,
  KitButton,
  ListRow,
  Notice,
  OptionCard,
  Section,
  StepProgress,
  TextField,
  color,
  font,
  radius,
  space,
  type,
} from "@/components/kit";
import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { PabiliPaymentChoice } from "@/lib/customer-trust";
import type { ErrandRow, NearbyRider, PabiliCategory } from "@/lib/errands";
import type { MapPin } from "@/features/map/map-html";
import type { ErrandRatingState } from "@/lib/ratings";
import type { ProblemReportState } from "@/lib/problem-reports";
import type { SukiState } from "@/lib/suki";

import { CATEGORIES, peso } from "./catalog";
import { DeliverySection, type DeliverySectionProps } from "./DeliverySection";
import { PromoCodeField } from "./PromoCodeField";
import { BudgetRequestCard, type BudgetRequestCardProps } from "./BudgetRequestCard";
import { ErrandTracker } from "./ErrandTracker";
import { ProblemReportCard, type ProblemPhotoDraft } from "./ProblemReportCard";
import { RateRiderCard } from "./RateRiderCard";
import { RiderPicker, type FastestRiderProps } from "./RiderPicker";
import { SukiCard } from "./SukiCard";
import {
  DropoffStep,
  ItemsStep,
  ReviewStep,
  StoreStep,
  type DropoffStepProps,
  type ItemPhotosProps,
  type StoreStepProps,
} from "./order/OrderSteps";
import { ORDER_STEPS, ORDER_STEP_TITLES, REVIEW_STEP, type OrderField, type OrderStep } from "./order/order-steps";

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
  /** F3.1 — the Padeliver form: pickup instead of shopping, no budget. */
  padeliver?: boolean;
  /** Padeliver: optional proof the seller was paid (F3.4). */
  sellerProof?: {
    screenshotAdded: boolean;
    onPickScreenshot: () => void;
    onRemoveScreenshot: () => void;
    note: string;
    onNote: (v: string) => void;
  };
  /** Pabili: who pays the store (F2.4 partial) and the new-customer limit hint (F1.2). */
  payment?: {
    choice: PabiliPaymentChoice;
    onChoice: (v: PabiliPaymentChoice) => void;
    /** Shown under the budget while the new-customer limit applies. */
    capHint: string | null;
    /** Over that limit and paying the store: why. */
    payStoreNote?: string | null;
  };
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
    /** Tap to add a common item to the description. */
    quickItems?: { item: string; added: boolean }[];
    onQuickItem?: (item: string) => void;
    /** One-tap budget amounts (PHP), already within any new-customer limit. */
    budgetPresets?: number[];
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
  /** Changes with every new error; the screen scrolls to it. */
  errorToken?: number;
  /** The field the error is about: shown under it. Null: at the top. */
  errorField?: OrderField | null;
  riderError: string | null;
  /** F6.5 — the rider's request for a bigger budget, while it waits. */
  budgetRequest?: BudgetRequestCardProps | null;
  onCreate: () => void;
  onRefreshStatus: () => void;
  /** F5.6 — cancel before the rider starts shopping. */
  cancelling: boolean;
  onCancelErrand: () => void;
  onOpenReceipt: () => void;
  onOpenDropoffPhoto?: () => void;
  /** ADR-050/051: the handoff code and when the rider said "I'm here". */
  handoff?: { code: string | null; arrivedAt: string | null } | null;
  /** The rider's short name while they do this errand (ADR-045). */
  riderName?: string | null;
  /** F9.1: the voucher on the open errand. */
  errandVoucher?: { kind: VoucherKind; discountCentavos: number } | null;
  /** F9.1: the voucher's cut of a given rider fee, for the rider picker. */
  riderDiscount?: (feeCentavos: number) => number;
  onSelectRider: (riderId: string) => void;
  onReloadRiders: () => void;
  /** F2.8 — Fastest rider offers for this awaiting errand. */
  fastest?: FastestRiderProps | null;
  /**
   * An errand opened by id (from Activity, a push, a reload) that hasn't loaded yet. The screen
   * shows a loading state instead of the empty order form, so the form doesn't flash first.
   */
  opening?: { error: string | null; onRetry: () => void } | null;
  /** F7.3 — rate the rider once the errand is delivered. Null until known, or when it can't be rated. */
  rating?: {
    state: ErrandRatingState | null;
    onSubmit: (rating: { stars: number; tags: string[]; comment: string | null }) => Promise<string | null>;
  };
  /** F7.4 — why the errand was cancelled (ops' reason or the no-rider timeout). */
  cancelReason?: string | null;
  /** F7.4 — report a problem with a delivered errand (48 h), then see how ops closed it. Null until known. */
  problem?: {
    state: ProblemReportState | null;
    onSubmit: (report: ProblemReportInput & { photos: ProblemPhotoDraft[] }) => Promise<string | null>;
  };
  /** F9.5 — under a delivered errand: the rider's name and, after 3 errands together, "make them your suki". */
  suki?: {
    state: SukiState | null;
    onAdd: () => Promise<string | null>;
    onManage: () => void;
  };
  /** F9.5 — booking a suki directly: the request goes straight to them. Null for the normal rider list. */
  pinnedSuki?: { name: string; onClear: () => void } | null;
  /**
   * The Pabili order stepper (spec 2026-12-19-pabili-flow-v3, §1): one question per screen, then a review.
   * Absent: the one-page form (Padeliver keeps it for now).
   */
  /** Under a delivered or cancelled Pabili: start the same order again, prefilled, at the review. */
  onOrderAgain?: () => void;
  stepper?: {
    step: OrderStep;
    onContinue: () => void;
    /** Back inside the flow (header and Android back), from step 2 on. */
    onStepBack: () => void;
    /** From the review: open that step; its Continue comes straight back. */
    onEdit: (step: OrderStep) => void;
    recent: RecentOrder[];
    onRecent: (order: RecentOrder) => void;
    /** F2.1 — photos of what to buy. */
    photos: ItemPhotosProps;
    dropoff: Omit<DropoffStepProps, "dropoffPin" | "landmark" | "onLandmark" | "landmarkError">;
    categoryLabel: string;
    /** F2.7 — the store directory on the store step. */
    store?: StoreStepProps["store"];
  } | null;
};

/** Customer home, layout only. The screen in app/(customer) owns the data. */
export function CustomerHomeView(p: CustomerHomeViewProps) {
  const { form } = p;
  const budgetPhp = Number.parseFloat(form.budget.replace(/,/g, ""));
  const quote = p.delivery.quote;
  // F9.1: what the customer pays for delivery, after the voucher the server picked.
  const feePhp = quote ? centavosToPhp(quote.feeCentavos - quote.discountCentavos) : null;
  const hasBudget = Number.isFinite(budgetPhp) && budgetPhp > 0;
  // What is paid at the door, by the server's rule: the budget only when the rider
  // fronts it, plus the quoted fees. Nothing is guessed before the server prices it.
  const estimate =
    quote == null || feePhp == null
      ? undefined
      : quote.fareBasis === "rider_store_dropoff"
        ? `+ from ${peso(feePhp)}`
        : p.padeliver
          ? peso(feePhp)
          : hasBudget
          ? peso(
              centavosToPhp(
                doorSettlementDueCentavos({
                  goodsCentavos: doorGoodsCentavos({
                    kind: RequestKind.Pabili,
                    settlementMode: p.payment?.choice ?? SettlementMode.RiderFrontsCod,
                    goodsCentavos: phpToCentavos(budgetPhp),
                  }),
                  deliveryFeeCentavos: quote.feeCentavos - quote.discountCentavos,
                  serviceFeeCentavos: quote.serviceFeeCentavos,
                }),
              ),
            )
          : `+ ${peso(feePhp)} delivery`;
  const hasActive = p.errand != null && ACTIVE_STATUSES.includes(p.errand.status);
  // An errand on screen, open or finished, is all the screen shows: no order form and no Create button, so a second
  // order isn't placed by accident. The next one starts from Home, Services or "Order this again".
  const opening = p.opening != null;
  const showForm = p.errand == null && !opening;
  const fieldError = (field: OrderField) =>
    p.error && p.errorField === field ? { error: p.error, revealOn: p.errorToken } : undefined;
  // Optional fields stay folded until wanted (or already filled), so the form asks less up front.
  const [showStore, setShowStore] = useState(() => form.pickupHint.trim() !== "");
  const [showProof, setShowProof] = useState(
    () => !!p.sellerProof && (p.sellerProof.screenshotAdded || p.sellerProof.note !== ""),
  );
  // The Pabili form is the stepper; Padeliver (and an errand on screen) never are.
  const stepper = showForm && !p.padeliver ? (p.stepper ?? null) : null;
  const step = stepper?.step ?? null;
  // The one-page form's sections, when there is no stepper.
  const longForm = showForm && !stepper;
  const stepBack = stepper && step != null && step > 0 ? stepper.onStepBack : null;
  // Android's back button moves back a step too, instead of leaving half an order.
  useEffect(() => {
    if (!stepBack || Platform.OS === "web") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      stepBack();
      return true;
    });
    return () => sub.remove();
  }, [stepBack]);
  const [showPromo, setShowPromo] = useState(false);
  const tracker = p.errand ? (
    <ErrandTracker
      key="errand"
      errand={p.errand}
      receipt={p.receipt}
      cancelling={p.cancelling}
      onCancel={p.onCancelErrand}
      onOpenReceipt={p.onOpenReceipt}
      onOpenDropoffPhoto={p.onOpenDropoffPhoto}
      handoff={p.handoff}
      voucher={p.errandVoucher}
      cancelReason={p.cancelReason ?? null}
      riderName={p.riderName}
      afterStatus={
        p.errand.status === ErrandStatus.Delivered && (p.rating?.state || p.suki?.state || p.problem?.state) ? (
          <View key={p.errand.id} style={{ gap: space.md }}>
            {p.rating?.state ? <RateRiderCard state={p.rating.state} onSubmit={p.rating.onSubmit} /> : null}
            {p.suki?.state ? (
              <SukiCard state={p.suki.state} onAdd={p.suki.onAdd} onManage={p.suki.onManage} />
            ) : null}
            {p.problem?.state ? <ProblemReportCard state={p.problem.state} onSubmit={p.problem.onSubmit} /> : null}
          </View>
        ) : null
      }
    />
  ) : null;
  const paysStore = p.payment?.choice === SettlementMode.CustomerPaidSeller;
  const budgetHint =
    p.payment?.capHint ??
    (paysStore
      ? "What the items cost, so your rider knows what to pick up."
      : "Your rider fronts this and you pay the receipt total at the door.");
  // Riders only front the budget on a cash-on-delivery Pabili.
  const ridersFront =
    p.errand != null &&
    p.errand.kind !== "padeliver" &&
    p.errand.settlementMode === SettlementMode.RiderFrontsCod;

  return (
    <AppScreen
      pinHeader
      stickyColor={color.blue}
      refreshing={p.refreshing}
      // Up to a new error, or to a new errand: the form above it collapses, so
      // the old scroll offset would leave the page part-way down.
      // A new step starts at its top, like a new screen.
      scrollToTopOn={(p.errorField ? null : p.errorToken) ?? p.errand?.id ?? (step != null ? `step-${step}` : undefined)}
      onRefresh={p.errand ? p.onRefreshStatus : undefined}
      header={
        <AppHeader
          tone="blue"
          // One row, so the pinned part leaves room for the form and the keyboard.
          compact
          eyebrow={p.padeliver ? "Delivery · Bogo City" : "Shop · Bogo City"}
          title={
            opening
              ? "Your errand"
              : step != null
                ? ORDER_STEP_TITLES[step]
                : showForm
                  ? (p.padeliver ? "What are we picking up?" : "What do you need?")
                  : p.errand && p.errand.status !== ErrandStatus.AwaitingRider
                    ? "Your errand"
                    : "Request placed"
          }
          onBack={stepBack ?? p.onBack}
          right={
            hasActive ? (
              <HeaderBadge icon="bag-handle-outline" label="1" accessibilityLabel="1 active errand" />
            ) : undefined
          }
        >
          {step != null ? (
            <View style={{ marginBottom: step === 0 ? space.md : 0 }}>
              <StepProgress steps={ORDER_STEPS} current={step} tone="blue" />
            </View>
          ) : null}
          {showForm && (step == null || step === 0) ? (
          <TextField
            icon={p.padeliver ? "cube-outline" : "basket-outline"}
            value={form.description}
            onChangeText={form.onDescription}
            placeholder={p.padeliver ? "e.g. 1 small box of documents" : "e.g. 2 kg rice, 1 dozen eggs"}
            accessibilityLabel={p.padeliver ? "What to pick up" : "What to buy"}
            multiline
          />
          ) : null}
          {showForm && (step == null || step === 0) && form.quickItems?.length && form.onQuickItem ? (
            // Common items, one tap each: less typing for the usual errands.
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ marginHorizontal: -space.xl, marginTop: space.sm }}
              contentContainerStyle={{ gap: space.xs, paddingHorizontal: space.xl }}
            >
              {form.quickItems.map(({ item, added }) => (
                <QuickItem key={item} label={item} added={added} onPress={() => form.onQuickItem?.(item)} />
              ))}
            </ScrollView>
          ) : null}
        </AppHeader>
      }
      bottomBar={
        stepper && step != null && step < REVIEW_STEP ? (
          <BottomBar>
            <KitButton variant="accent" label="Continue" onPress={stepper.onContinue} />
          </BottomBar>
        ) : showForm ? (
          <BottomBar>
            <KitButton
              variant="accent"
              icon={p.pinnedSuki ? "heart" : undefined}
              label={p.pinnedSuki ? `Send to ${p.pinnedSuki.name}` : stepper ? "Find a rider" : "Create request"}
              trailing={estimate}
              onPress={p.onCreate}
              loading={p.busy}
            />
          </BottomBar>
        ) : undefined
      }
    >
      {p.error && !p.errorField ? <Notice key="error">{p.error}</Notice> : null}
      {p.riderError ? <Notice key="rider-error">{p.riderError}</Notice> : null}

      {opening ? (
        <Card key="opening">
          {p.opening?.error ? (
            <EmptyState
              icon="cloud-offline-outline"
              art={<NorteArt name="offline" size={160} label="" />}
              title="Couldn't load your errand"
              body={p.opening.error}
              action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={p.opening.onRetry} />}
            />
          ) : (
            <EmptyState icon="bag-handle-outline" loading title="Loading your errand…" />
          )}
        </Card>
      ) : null}

      {p.budgetRequest && p.errand?.status === ErrandStatus.Purchasing && !opening ? (
        <BudgetRequestCard key="budget-request" {...p.budgetRequest} />
      ) : null}

      {/* The one thing to do now comes first; the errand itself follows. */}
      {!opening && p.errand?.status === ErrandStatus.AwaitingRider ? (
        <Section
          key="riders"
          title="Pick a rider"
          hint={ridersFront ? "Online nearby, verified, and able to front your budget." : "Online nearby and verified."}
        >
          <RiderPicker
            riders={p.riders}
            matching={p.matching}
            selectingId={p.selectingId}
            onSelect={p.onSelectRider}
            onRefresh={p.onReloadRiders}
            fastest={p.fastest ?? null}
            discountFor={p.riderDiscount}
            mapPins={[
              ...(p.errand.pickupPoint
                ? [{ id: "pickup", kind: "pickup" as const, lng: p.errand.pickupPoint.lng, lat: p.errand.pickupPoint.lat }]
                : []),
              ...(p.errand.dropoffPoint
                ? [{ id: "dropoff", kind: "dropoff" as const, lng: p.errand.dropoffPoint.lng, lat: p.errand.dropoffPoint.lat }]
                : []),
            ] satisfies MapPin[]}
          />
        </Section>
      ) : null}

      {/* Under the rider list it needs a heading; on its own the screen title already says "Your errand". */}
      {opening ? null : p.errand?.status === ErrandStatus.AwaitingRider ? (
        <Section key="errand" title="Your errand">
          {tracker}
        </Section>
      ) : (
        tracker
      )}

      {!opening && p.errand && p.onOrderAgain ? (
        <KitButton
          key="order-again"
          variant="outline"
          icon="refresh"
          label="Order this again"
          onPress={p.onOrderAgain}
        />
      ) : null}

      {showForm && p.pinnedSuki && (step == null || step === 0 || step === REVIEW_STEP) ? (
        <Card key="suki-pinned" flush>
          <ListRow
            icon="heart"
            iconTone="coral"
            label={`Rider: ${p.pinnedSuki.name}`}
            detail="Your suki. This request goes straight to them."
            divider={false}
            right={<KitButton variant="quiet" label="Change" onPress={p.pinnedSuki.onClear} />}
          />
        </Card>
      ) : null}

      {/* Only at the start of a new request, not above the form that follows a finished errand. */}
      {showForm && !p.errand && (step == null || step === 0) ? (
        <NorteArt
          key="art"
          name={p.padeliver ? "delivery" : "shop"}
          size={160}
          label=""
          style={{ alignSelf: "center" }}
        />
      ) : null}

      {stepper && step === 0 ? (
        <ItemsStep
          key="step-items"
          photos={stepper.photos}
          recent={stepper.recent}
          onRecent={stepper.onRecent}
          category={form.category}
          onCategory={form.onCategory}
          budget={form.budget}
          onBudget={form.onBudget}
          budgetPresets={form.budgetPresets ?? []}
          budgetHint={budgetHint}
          budgetError={fieldError("budget")}
        />
      ) : null}
      {stepper && step === 1 ? (
        <DropoffStep
          key="step-dropoff"
          {...stepper.dropoff}
          dropoffPin={p.delivery.dropoffPin}
          landmark={form.dropoff}
          onLandmark={form.onDropoff}
          landmarkError={fieldError("landmark")}
        />
      ) : null}
      {stepper && step === 2 ? (
        <StoreStep
          key="step-store"
          delivery={p.delivery}
          storeName={form.pickupHint}
          onStoreName={form.onPickupHint}
          store={stepper.store ?? null}
          payment={p.payment ? { choice: p.payment.choice, onChoice: p.payment.onChoice } : null}
          payStoreNote={p.payment?.payStoreNote ?? null}
        />
      ) : null}
      {stepper && step === REVIEW_STEP ? (
        <ReviewStep
          key="step-review"
          description={form.description}
          photos={stepper.photos.list}
          categoryLabel={stepper.categoryLabel}
          budget={form.budget}
          landmark={form.dropoff}
          storeMode={p.delivery.storeMode}
          storeName={form.pickupHint}
          paymentChoice={p.payment?.choice ?? SettlementMode.RiderFrontsCod}
          delivery={p.delivery}
          onEdit={stepper.onEdit}
        />
      ) : null}

      {p.padeliver || !longForm ? null : (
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
      )}

      {longForm ? (
        <Section key="delivery" title="Delivery" hint="The fee is worked out from your pins and fixed when you order.">
          <DeliverySection {...p.delivery} />
        </Section>
      ) : null}

      {longForm ? (
      <Section key="details" title="Details">
        <Card>
          <View style={{ gap: space.lg }}>
            {p.padeliver ? null : (
            <TextField
              label="Estimated budget"
              testID="request-budget"
              prefix="₱"
              keyboardType="decimal-pad"
              value={form.budget}
              onChangeText={form.onBudget}
              placeholder="850"
              hint={budgetHint}
            />
            )}
            {p.padeliver || !form.budgetPresets?.length ? null : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }} accessibilityLabel="Quick budget">
                {form.budgetPresets.map((php) => (
                  <Chip
                    key={php}
                    label={peso(php)}
                    selected={Number.parseFloat(form.budget.replace(/,/g, "")) === php}
                    onPress={() => form.onBudget(String(php))}
                  />
                ))}
              </View>
            )}
            {!p.padeliver && !showStore ? (
              <KitButton variant="quiet" icon="storefront-outline" label="Add a store name (optional)" onPress={() => setShowStore(true)} />
            ) : (
            <TextField
              label={p.padeliver ? "Pickup details" : "Store name (optional)"}
              icon={p.padeliver ? "cube-outline" : "storefront-outline"}
              value={form.pickupHint}
              onChangeText={form.onPickupHint}
              placeholder={p.padeliver ? "e.g. Maria at Gaisano customer service, 0917 123 4567" : "e.g. Gaisano Bogo grocery"}
              hint={p.padeliver ? "Who to meet or where to ask, so your rider finds it." : undefined}
            />
            )}
            <TextField
              label="Drop-off landmark"
              testID="request-dropoff-landmark"
              icon="location-outline"
              value={form.dropoff}
              onChangeText={form.onDropoff}
              placeholder="e.g. blue gate near Bogo Plaza"
              hint="Helps your rider find the exact door."
              {...fieldError("landmark")}
            />
          </View>
        </Card>
      </Section>
      ) : null}

      {longForm && !p.padeliver && p.payment ? (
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
              selected={paysStore}
              onPress={() => p.payment?.onChoice(SettlementMode.CustomerPaidSeller)}
            />
          </View>
        </Section>
      ) : null}

      {showForm && p.padeliver && p.sellerProof && !showProof ? (
        <Card key="seller-proof-closed" flush>
          <ListRow
            icon="receipt-outline"
            iconTone="coral"
            label="Already paid the seller?"
            detail="Optional: add the payment screenshot or order details."
            divider={false}
            onPress={() => setShowProof(true)}
          />
        </Card>
      ) : null}

      {showForm && p.padeliver && p.sellerProof && showProof ? (
        <Section
          key="seller-proof"
          title="Already paid the seller? (optional)"
          hint="Add the payment screenshot or the order details, so your rider can claim it."
        >
          <Card>
            <View style={{ gap: space.lg }}>
              <KitButton
                variant="outline"
                icon={p.sellerProof.screenshotAdded ? "checkmark-circle" : "image-outline"}
                label={p.sellerProof.screenshotAdded ? "Screenshot added. Change it" : "Add payment screenshot"}
                onPress={p.sellerProof.onPickScreenshot}
              />
              {p.sellerProof.screenshotAdded ? (
                <KitButton variant="quiet" icon="close" label="Remove screenshot" onPress={p.sellerProof.onRemoveScreenshot} />
              ) : null}
              <TextField
                label="Order details"
                icon="document-text-outline"
                value={p.sellerProof.note}
                onChangeText={p.sellerProof.onNote}
                maxLength={SELLER_PROOF_NOTE_MAX_CHARS}
                placeholder="e.g. Order #1234, under Maria"
              />
            </View>
          </Card>
        </Section>
      ) : null}

      {/* Optional, so it comes after everything the order needs. */}
      {longForm && !showPromo ? (
        <Card key="promo-closed" flush>
          <ListRow
            icon="pricetag-outline"
            iconTone="coral"
            label="Have a promo code?"
            detail="Optional: it comes off your delivery fee."
            divider={false}
            onPress={() => setShowPromo(true)}
          />
        </Card>
      ) : null}
      {longForm && showPromo ? (
        <Section key="promo" title="Have a promo code?">
          <Card>
            <PromoCodeField onApplied={p.delivery.onRetryQuote} />
          </Card>
        </Section>
      ) : null}
    </AppScreen>
  );
}

/** A common item: tap to add it to the list; shows a tick once it is there. */
function QuickItem({ label, added, onPress }: { label: string; added: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={added ? `${label}, added` : `Add ${label}`}
      accessibilityState={{ selected: added }}
      onPress={onPress}
      // 34 pt chip, 44 pt tall target (TOUCH); vertical only, so chips 4 pt apart don't share taps.
      hitSlop={{ top: 5, bottom: 5 }}
      style={({ pressed }) => [quick.chip, added && quick.chipAdded, pressed && quick.pressed]}
    >
      <Icon name={added ? "checkmark" : "add"} size={14} color={added ? color.blue : color.white} />
      <Text style={[quick.text, added && quick.textAdded]} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </Pressable>
  );
}

const quick = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 34,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.55)",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  chipAdded: {
    backgroundColor: color.white,
    borderColor: color.white,
  },
  pressed: {
    opacity: 0.8,
  },
  text: {
    ...type.caption,
    fontFamily: font.bold,
    color: color.white,
  },
  textAdded: {
    color: color.blue,
  },
});
