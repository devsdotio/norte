import { StyleSheet, Text, View } from "react-native";

import { Card, KitButton, color, space, type } from "@/components/kit";
import { pesoFromCentavos } from "@/features/shared/money";
import type { BudgetRequest } from "@/lib/budget-requests";

export type BudgetRequestCardProps = {
  request: BudgetRequest;
  /** About what the customer pays at the door if they approve (`budgetDoorEstimateCentavos`). */
  doorEstimateCentavos: number;
  busy: boolean;
  onApprove: () => void;
  onKeep: () => void;
};

/**
 * F6.5 — the rider asks to spend more than the budget. Shown above the tracker while the request waits; the rider
 * doesn't pay more until the customer approves.
 */
export function BudgetRequestCard({ request, doorEstimateCentavos, busy, onApprove, onKeep }: BudgetRequestCardProps) {
  const total = pesoFromCentavos(request.requestedCentavos);
  return (
    <Card>
      <View style={styles.body} accessibilityLiveRegion="polite">
        <Text style={styles.title}>Your rider needs a bigger budget</Text>
        <Text style={styles.line}>
          {`Items: ${total} (you set ${pesoFromCentavos(request.budgetCentavos)}). Pay at the door: about ${pesoFromCentavos(
            doorEstimateCentavos,
          )}.`}
        </Text>
        {request.note ? <Text style={styles.note}>{`“${request.note}”`}</Text> : null}
        <KitButton label={`Approve ${total}`} icon="checkmark" onPress={onApprove} loading={busy} disabled={busy} />
        <KitButton variant="outline" label="Keep my budget" onPress={onKeep} disabled={busy} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.sm },
  title: { ...type.title, fontSize: 17, lineHeight: 22, color: color.text },
  line: { ...type.body, color: color.text },
  note: { ...type.caption, color: color.textMuted },
});
