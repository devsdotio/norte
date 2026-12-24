import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { KitButton, TextField, space } from "@/components/kit";
import { haptics } from "@/lib/haptics";
import { applyPromoCode } from "@/lib/vouchers";

/** F9.1: type a promo code; the server checks it and keeps the voucher for you. `onApplied` re-prices the order. */
export function PromoCodeField({ onApplied }: { onApplied?: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [done, setDone] = useState(false);

  async function apply() {
    setBusy(true);
    setError(undefined);
    const result = await applyPromoCode(code);
    setBusy(false);
    if (result.error) {
      haptics.error();
      setError(result.error);
      return;
    }
    haptics.success();
    setDone(true);
    setCode("");
    onApplied?.();
  }

  return (
    <View style={styles.box}>
      <TextField
        label="Promo code"
        icon="pricetag-outline"
        value={code}
        onChangeText={(t) => {
          setCode(t);
          setDone(false);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={16}
        error={error}
        hint={done ? "Added. The best voucher comes off your delivery fee." : undefined}
        returnKeyType="done"
        onSubmitEditing={() => code.trim().length >= 4 && !busy && void apply()}
      />
      <KitButton
        variant="outline"
        label="Apply"
        loading={busy}
        disabled={busy || code.trim().length < 4}
        onPress={() => void apply()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.sm },
});
