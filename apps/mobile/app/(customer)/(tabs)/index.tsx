import {
  ErrandStatus,
  PHASE1_BOGO,
  RequestKind,
  centavosToPhp,
  phpToCentavos,
  resolveSettlementMode,
} from "@sugo/shared";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { createPabiliErrand, type ErrandRow, type PabiliCategory } from "@/lib/errands";

const CATEGORIES: { value: PabiliCategory; label: string }[] = [
  { value: "food", label: "Food" },
  { value: "grocery", label: "Grocery" },
  { value: "pharmacy", label: "Pharmacy" },
  { value: "other", label: "Other" },
];

function statusLabel(status: ErrandStatus): string {
  switch (status) {
    case ErrandStatus.AwaitingRider:
      return "Waiting for you to pick a rider";
    case ErrandStatus.AwaitingConfirm:
      return "Waiting for the rider to confirm";
    case ErrandStatus.Confirmed:
      return "Rider confirmed";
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
    setDescription("");
    setBudget("");
    setDropoff("");
    setPickupHint("");
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Title>Pabili request</Title>
        <Subtitle>
          Bogo pilot · delivery ₱{PHASE1_BOGO.deliveryFeeBasePhp} · a rider picks it up from
          the nearby list next.
        </Subtitle>

        {error ? <ErrorText>{error}</ErrorText> : null}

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
                    borderColor: active ? "#0EA5A0" : "#334155",
                    backgroundColor: active ? "#0F766E" : "transparent",
                  }}
                >
                  <Text style={{ color: active ? "#FFFFFF" : "#CBD5E1" }}>{option.label}</Text>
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
