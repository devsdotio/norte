import { centavosToPhp, tierCapForVehicle } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useState } from "react";

import { Card, KitButton, ListRow, Notice, Section, TextField, space } from "@/components/kit";
import { peso, pesoFromCentavos } from "@/features/shared/money";

import { useRiderWork } from "./rider-work";

/**
 * Cash on hand (what the rider carries to front Pabili orders). On Account it's always the editor; on Home (`brief`)
 * only until it's set, then a short line pointing to Account.
 */
export function CashOnHandCard({ brief = false }: { brief?: boolean }) {
  const work = useRiderWork();
  const { profile, presence } = work;
  // What is being typed; null shows the saved amount.
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saved = presence?.declaredCashCentavos ?? 0;
  const tier = profile?.vehicleTier ?? null;
  const cap = tier != null ? tierCapForVehicle(tier) : null;
  const input = draft ?? (saved > 0 ? String(centavosToPhp(saved)) : "");
  const text = input.replace(/,/g, "").trim();
  const amount = Number(text);
  // Check the amount as it's typed, not after saving (error prevention).
  const problem =
    text !== "" && (!Number.isFinite(amount) || amount < 0)
      ? "Enter an amount in pesos."
      : cap != null && amount > cap
        ? `Your tier caps cash on hand at ${peso(cap)}.`
        : null;

  if (brief && saved > 0) {
    return (
      <Card flush>
        <ListRow
          icon="cash-outline"
          label={`Cash on hand: ${pesoFromCentavos(saved)}`}
          detail="Carrying a different amount? Change it in Account."
          divider={false}
          onPress={() => router.navigate("/(rider)/(tabs)/rider-account" as Href)}
        />
      </Card>
    );
  }

  async function onSave() {
    setNote(null);
    setError(null);
    const result = await work.saveCash(amount);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDraft(null);
    setNote(`Saved. You're carrying ${peso(amount)}.`);
  }

  return (
    <Section title="Cash on hand" hint={
        presence && saved === 0
          ? "Enter what you're carrying. With ₱0, you won't get Shop orders where you pay the store first."
          : "What you're carrying now to front Shop orders."
      }>
      <Card style={{ gap: space.md }}>
        <TextField
          prefix="₱"
          keyboardType="decimal-pad"
          value={input}
          onChangeText={(t) => {
            setDraft(t);
            setNote(null);
            setError(null);
          }}
          placeholder={cap != null ? `Up to ${cap.toLocaleString("en-PH")}` : undefined}
          accessibilityLabel="Cash on hand in pesos"
          error={problem ?? undefined}
          hint={cap != null ? `Your tier caps this at ${peso(cap)}.` : undefined}
        />
        <KitButton
          variant="accent"
          label="Save cash on hand"
          onPress={() => void onSave()}
          loading={work.busy === "cash"}
          disabled={text === "" || problem != null}
        />
        {error ? <Notice>{error}</Notice> : null}
        {note ? <Notice tone="info">{note}</Notice> : null}
      </Card>
    </Section>
  );
}
