import {
  ErrandStatus,
  PHASE1_BOGO,
  RequestKind,
  brandColors,
  centavosToPhp,
  onBrandColor,
  phpToCentavos,
  resolveSettlementMode,
} from "@norte/shared";
import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import {
  fetchErrandReceipt,
  receiptSignedUrl,
  type ErrandReceiptRow,
} from "@/lib/errand-receipts";
import {
  createPabiliErrand,
  fetchErrand,
  matchNearbyRiders,
  selectRider,
  type ErrandRow,
  type NearbyRider,
  type PabiliCategory,
} from "@/lib/errands";
import { readRiderGps } from "@/lib/rider-location";

const CATEGORIES: { value: PabiliCategory; label: string }[] = [
  { value: "food", label: "Food" },
  { value: "grocery", label: "Grocery" },
  { value: "pharmacy", label: "Pharmacy" },
  { value: "other", label: "Other" },
];

const TIER_LABEL: Record<number, string> = {
  1: "Micro mobility",
  2: "Moto",
  3: "Local utility",
  4: "Four wheel",
};

function statusLabel(status: ErrandStatus): string {
  switch (status) {
    case ErrandStatus.AwaitingRider:
      return "Waiting for you to pick a rider";
    case ErrandStatus.AwaitingConfirm:
      return "Waiting for the rider to confirm";
    case ErrandStatus.Confirmed:
      return "Rider confirmed";
    case ErrandStatus.Purchasing:
      return "Rider is shopping";
    case ErrandStatus.PickingUp:
      return "Rider is picking up";
    case ErrandStatus.InTransit:
      return "On the way to you";
    case ErrandStatus.Delivered:
      return "Delivered";
    default:
      return status;
  }
}

export default function CustomerHomeScreen() {
  const { user, signOut } = useAuth();
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<PabiliCategory>("grocery");
  const [budget, setBudget] = useState("");
  const [dropoff, setDropoff] = useState("");
  const [pickupHint, setPickupHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ErrandRow | null>(null);
  const [riders, setRiders] = useState<NearbyRider[] | null>(null);
  const [matching, setMatching] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [riderError, setRiderError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [receipt, setReceipt] = useState<ErrandReceiptRow | null>(null);

  const loadRiders = useCallback(async (errand: ErrandRow) => {
    setMatching(true);
    setRiderError(null);
    setRiders(null);

    const gps = await readRiderGps();
    if (!gps.coords) {
      setMatching(false);
      setRiderError(gps.error ?? "Location unavailable.");
      return;
    }

    const result = await matchNearbyRiders({
      lng: gps.coords.lng,
      lat: gps.coords.lat,
      kind: errand.kind,
      settlementMode: errand.settlementMode,
      estimatedGoodsCentavos: errand.estimatedGoodsCentavos,
    });
    setMatching(false);

    if (result.error) {
      setRiderError(result.error);
      return;
    }
    setRiders(result.riders ?? []);
  }, []);

  useEffect(() => {
    if (!created || created.status !== ErrandStatus.AwaitingRider) return;
    void loadRiders(created);
  }, [created, loadRiders]);

  async function onSelectRider(riderId: string) {
    if (!created) return;
    setSelectingId(riderId);
    setRiderError(null);
    const result = await selectRider(created.id, riderId);
    setSelectingId(null);
    if (result.error) {
      setRiderError(result.error);
      return;
    }
    if (result.errand) {
      setCreated(result.errand);
      setRiders(null);
    }
  }

  async function onRefreshStatus() {
    if (!created) return;
    setRefreshing(true);
    setRiderError(null);
    const result = await fetchErrand(created.id);
    setRefreshing(false);
    if (result.error) {
      setRiderError(result.error);
      return;
    }
    if (!result.errand) return;
    setCreated(result.errand);

    if (
      result.errand.kind === RequestKind.Pabili &&
      (result.errand.status === ErrandStatus.InTransit ||
        result.errand.status === ErrandStatus.Delivered)
    ) {
      const receiptResult = await fetchErrandReceipt(result.errand.id);
      if (!receiptResult.error) {
        setReceipt(receiptResult.receipt ?? null);
      }
    }
  }

  async function onOpenReceipt() {
    if (!receipt) return;
    const result = await receiptSignedUrl(receipt.storagePath);
    if (result.error || !result.url) {
      setRiderError(result.error ?? "Could not open the receipt.");
      return;
    }
    await Linking.openURL(result.url);
  }

  async function onCreate() {
    const text = description.trim();
    const landmark = dropoff.trim();
    const budgetPhp = Number.parseFloat(budget.replace(/,/g, ""));

    if (text.length < 3) {
      setError("Describe what to buy (at least 3 characters).");
      return;
    }
    if (!landmark) {
      setError("Add a drop-off landmark.");
      return;
    }
    if (!Number.isFinite(budgetPhp) || budgetPhp <= 0) {
      setError("Enter an estimated budget in pesos.");
      return;
    }

    // F2.4 (settlement mode UI) lands later; the pilot default is rider-fronts-COD.
    const settlementMode = resolveSettlementMode({
      requestKind: RequestKind.Pabili,
      estimatedGoodsPhp: budgetPhp,
      riderAvailableFloatPhp: Number.POSITIVE_INFINITY,
      requiresAdvancePayment: false,
      customerPrefersPrefund: false,
    });

    setBusy(true);
    setError(null);
    const result = await createPabiliErrand({
      description: text,
      category,
      estimatedGoodsCentavos: phpToCentavos(budgetPhp),
      dropoffLandmark: landmark,
      pickupHint: pickupHint.trim() || undefined,
      settlementMode,
    });
    setBusy(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    setCreated(result.errand ?? null);
    setReceipt(null);
    setDescription("");
    setBudget("");
    setDropoff("");
    setPickupHint("");
  }

  return (
    <Screen scroll={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Title>Pabili request</Title>
        <Subtitle>
          Bogo pilot · delivery ₱{PHASE1_BOGO.deliveryFeeBasePhp} · a rider picks it up from
          the nearby list next.
        </Subtitle>

        {error ? <ErrorText>{error}</ErrorText> : null}
        {riderError ? <ErrorText>{riderError}</ErrorText> : null}

        {created ? (
          <View
            style={{
              backgroundColor: "#1E293B",
              borderRadius: 12,
              padding: 14,
              marginBottom: 20,
            }}
          >
            <Text style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600" }}>
              {statusLabel(created.status)}
            </Text>
            <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 6 }}>
              {created.description ?? "Pabili"} · budget ₱
              {centavosToPhp(created.estimatedGoodsCentavos).toLocaleString("en-PH")} · delivery ₱
              {centavosToPhp(created.deliveryFeeCentavos).toLocaleString("en-PH")}
            </Text>
            <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
              Drop-off: {created.dropoffLandmark}
            </Text>

            {receipt ? (
              <View
                style={{
                  marginTop: 12,
                  borderTopWidth: 1,
                  borderTopColor: "#334155",
                  paddingTop: 12,
                }}
              >
                <Text style={{ color: "#E2E8F0", fontSize: 14, fontWeight: "600" }}>
                  Receipt · ₱{centavosToPhp(receipt.goodsTotalCentavos).toLocaleString("en-PH")}
                </Text>
                <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                  Pay at the door ₱
                  {centavosToPhp(
                    receipt.goodsTotalCentavos + created.deliveryFeeCentavos,
                  ).toLocaleString("en-PH")}{" "}
                  (goods + delivery)
                </Text>
                <View style={{ marginTop: 8 }}>
                  <Button label="View receipt photo" variant="ghost" onPress={() => void onOpenReceipt()} />
                </View>
              </View>
            ) : null}

            <View style={{ marginTop: 10 }}>
              <Button
                label="Refresh status"
                variant="ghost"
                onPress={() => void onRefreshStatus()}
                loading={refreshing}
              />
            </View>
          </View>
        ) : null}

        {created && created.status === ErrandStatus.AwaitingRider ? (
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600" }}>
              Nearby riders
            </Text>
            <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4, marginBottom: 8 }}>
              Online, KYC-approved, right service, and enough float for this budget.
            </Text>

            {matching ? (
              <Text style={{ color: "#94A3B8", fontSize: 13 }}>Finding riders near you…</Text>
            ) : null}

            {riders && riders.length === 0 ? (
              <Text style={{ color: "#94A3B8", fontSize: 13 }}>
                No eligible riders right now. Try again in a minute.
              </Text>
            ) : null}

            {riders?.map((rider) => (
              <View
                key={rider.riderId}
                style={{
                  backgroundColor: "#1E293B",
                  borderRadius: 12,
                  padding: 14,
                  marginBottom: 10,
                }}
              >
                <Text style={{ color: "#E2E8F0", fontSize: 15, fontWeight: "600" }}>
                  {TIER_LABEL[rider.vehicleTier] ?? `Tier ${rider.vehicleTier}`} · {
                    Math.round(rider.distanceMeters)
                  } m away
                </Text>
                <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                  Available float ₱
                  {centavosToPhp(rider.availableFloatCentavos).toLocaleString("en-PH")}
                </Text>
                <View style={{ marginTop: 8 }}>
                  <Button
                    label="Select this rider"
                    onPress={() => void onSelectRider(rider.riderId)}
                    loading={selectingId === rider.riderId}
                    disabled={selectingId != null}
                  />
                </View>
              </View>
            ))}

            {!matching ? (
              <Button
                label="Refresh nearby riders"
                variant="ghost"
                onPress={() => void loadRiders(created)}
              />
            ) : null}
          </View>
        ) : null}

        <View style={{ marginBottom: 16 }}>
          <Text style={{ color: "#94A3B8", marginBottom: 8 }}>What to buy</Text>
          <Field
            value={description}
            onChangeText={setDescription}
            placeholder="e.g. 2 kg rice, 1 dozen eggs"
            multiline
          />
        </View>

        <View style={{ marginBottom: 16 }}>
          <Text style={{ color: "#94A3B8", marginBottom: 8 }}>Category</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {CATEGORIES.map((option) => {
              const active = option.value === category;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setCategory(option.value)}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? brandColors.voltLime : "#334155",
                    backgroundColor: active ? brandColors.voltLime : "transparent",
                  }}
                >
                  <Text style={{ color: active ? onBrandColor.voltLime : "#CBD5E1" }}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ marginBottom: 16 }}>
          <Text style={{ color: "#94A3B8", marginBottom: 8 }}>Estimated budget (PHP)</Text>
          <Field
            keyboardType="decimal-pad"
            value={budget}
            onChangeText={setBudget}
            placeholder="e.g. 850"
          />
        </View>

        <View style={{ marginBottom: 16 }}>
          <Text style={{ color: "#94A3B8", marginBottom: 8 }}>Drop-off landmark</Text>
          <Field
            value={dropoff}
            onChangeText={setDropoff}
            placeholder="e.g. near Bogo Plaza, Poblacion"
          />
        </View>

        <View style={{ marginBottom: 16 }}>
          <Text style={{ color: "#94A3B8", marginBottom: 8 }}>Store hint (optional)</Text>
          <Field
            value={pickupHint}
            onChangeText={setPickupHint}
            placeholder="e.g. Gaisano Bogo grocery"
          />
        </View>

        <Button label="Create Pabili request" onPress={() => void onCreate()} loading={busy} />

        <View style={{ marginTop: 24, marginBottom: 16 }}>
          <Text style={{ color: "#94A3B8", marginBottom: 4 }}>Signed in</Text>
          <Text style={{ color: "#E2E8F0", fontSize: 16 }}>{user?.phone ?? user?.id}</Text>
        </View>

        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
      </ScrollView>
    </Screen>
  );
}
