import { goodsLimitCentavos } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { KitButton, TextField, color, space, type } from "@/components/kit";
import { pesoFromCentavos } from "@/features/shared/money";
import type { BudgetState } from "@/lib/budget-requests";

/** F6.5 — what the job card needs to let the rider ask for a bigger budget while shopping. */
export type BudgetForm = {
  budgetCentavos: number;
  state: BudgetState;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  amount: string;
  onAmount: (text: string) => void;
  note: string;
  onNote: (text: string) => void;
  onSubmit: () => void;
  busy: boolean;
};

function statusLine(state: BudgetState): string | null {
  const latest = state.latest;
  if (!latest) return null;
  switch (latest.status) {
    case "pending":
      return `Waiting for the customer to approve ${pesoFromCentavos(latest.requestedCentavos)}.`;
    case "approved":
      return `Approved: you can spend up to ${pesoFromCentavos(latest.requestedCentavos)}.`;
    case "declined":
      return `The customer kept their budget. Don't spend more than ${pesoFromCentavos(
        goodsLimitCentavos(latest.budgetCentavos, state.approvedCentavos),
      )}.`;
    default:
      return null;
  }
}

/** "Costs more than the budget?": the limit, the last answer, and the form to ask. */
export function BudgetRequestForm({ form, locked }: { form: BudgetForm; locked: boolean }) {
  const limit = goodsLimitCentavos(form.budgetCentavos, form.state.approvedCentavos);
  const status = statusLine(form.state);
  return (
    <View style={styles.box}>
      <Text style={styles.hint}>
        {`Budget ${pesoFromCentavos(form.budgetCentavos)}. You can spend up to ${pesoFromCentavos(limit)}. Ask before you pay.`}
      </Text>
      {status ? (
        <Text style={styles.status} accessibilityLiveRegion="polite">
          {status}
        </Text>
      ) : null}
      {form.open ? (
        <View style={styles.form}>
          <TextField
            label="New total"
            testID="budget-total"
            prefix="₱"
            keyboardType="decimal-pad"
            value={form.amount}
            onChangeText={form.onAmount}
            placeholder="0.00"
          />
          <TextField
            label="What changed? (optional)"
            value={form.note}
            onChangeText={form.onNote}
            maxLength={200}
            placeholder="Only the big pack is left"
          />
          <KitButton
            label="Ask the customer"
            icon="chatbubble-ellipses-outline"
            onPress={form.onSubmit}
            loading={form.busy}
            disabled={form.busy || locked}
          />
          <KitButton variant="quiet" label="Cancel" onPress={form.onClose} disabled={form.busy} />
        </View>
      ) : (
        <KitButton
          variant="quiet"
          icon="trending-up-outline"
          label="Costs more than the budget?"
          onPress={form.onOpen}
          disabled={locked}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.sm },
  form: { gap: space.sm },
  hint: { ...type.caption, color: color.textMuted },
  status: { ...type.body, color: color.text },
});
