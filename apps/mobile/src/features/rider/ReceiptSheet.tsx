import { goodsLimitCentavos } from "@norte/shared";
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, Notice, SwipeButton, color, font, radius, space, type } from "@/components/kit";
import { pesoFromCentavos as peso } from "@/features/shared/money";
import { useAppLockStatus } from "@/lib/app-lock-context";
import type { ErrandRow } from "@/lib/errands";

import type { ReceiptForm } from "./ActiveJobCard";
import type { BudgetForm } from "./BudgetRequestForm";
import {
  RECEIPT_KEYS,
  formatReceiptEntry,
  pressReceiptKey,
  receiptCheck,
  receiptTotalCentavos,
  type ReceiptCheck,
  type ReceiptKey,
} from "./receipt-entry";

type ReceiptSheetProps = {
  job: ErrandRow;
  receipt: ReceiptForm;
  budget?: BudgetForm;
  error: string | null;
  locked: boolean;
};

/**
 * Done shopping, step 2 (spec 2026-12-19 §4.3): the photo is taken; the rider types only the grand total on a big
 * pad and swipes. Over what they may spend without asking (F6.5), the swipe asks the customer instead.
 */
export function ReceiptSheet({ job, receipt, budget, error, locked }: ReceiptSheetProps) {
  const insets = useSafeAreaInsets();
  // Native modals sit above the app lock (F1.12): hide while it shows; the sheet comes back on unlock.
  const appLocked = useAppLockStatus() === "locked";

  const totalCentavos = receiptTotalCentavos(receipt.amount);
  const budgetCentavos = budget?.budgetCentavos ?? job.estimatedGoodsCentavos;
  const approvedCentavos = budget?.state.approvedCentavos ?? null;
  const check = receiptCheck({
    kind: job.kind,
    settlementMode: job.settlementMode,
    totalCentavos,
    budgetCentavos,
    approvedCentavos,
  });
  const limitCentavos = goodsLimitCentavos(budgetCentavos, approvedCentavos);
  const pending = budget?.state.latest?.status === "pending" ? budget.state.latest.requestedCentavos : null;
  const waiting = check === "needs_approval" && pending != null && totalCentavos != null && pending >= totalCentavos;

  const press = (key: ReceiptKey) => receipt.onAmount((prev) => pressReceiptKey(prev, key));

  return (
    <Modal
      visible={receipt.sheetOpen && !appLocked}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={receipt.onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={receipt.onClose} accessibilityLabel="Close" />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]}
        >
          <View style={styles.handle} />
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            alwaysBounceVertical={false}
          >
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={styles.title}>
                  Receipt total
                </Text>
                <Text style={styles.hint}>Type only the grand total, not each item.</Text>
              </View>
              <Pressable onPress={receipt.onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} style={styles.close}>
                <Icon name="close" size={22} color={color.text} />
              </Pressable>
            </View>

            <View style={styles.photoRow}>
              {receipt.photoUri ? (
                <Image source={{ uri: receipt.photoUri }} style={styles.thumb} accessibilityLabel="Receipt photo" />
              ) : (
                <View style={[styles.thumb, styles.thumbEmpty]}>
                  <Icon name="receipt-outline" size={22} color={color.textMuted} />
                </View>
              )}
              <Text style={styles.photoText}>Receipt photo taken</Text>
              <Pressable
                onPress={receipt.onRetake}
                disabled={receipt.busy || locked}
                accessibilityRole="button"
                hitSlop={8}
                style={styles.retake}
              >
                <Text style={styles.retakeText}>Retake</Text>
              </Pressable>
            </View>

            <Text
              testID="receipt-total"
              style={styles.amount}
              accessibilityLabel={`Total paid ${totalCentavos != null ? peso(totalCentavos) : "not entered"}`}
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {`₱${formatReceiptEntry(receipt.amount)}`}
            </Text>
            <BudgetLine check={check} budgetCentavos={budgetCentavos} totalCentavos={totalCentavos} limitCentavos={limitCentavos} />

            {error ? <Notice>{error}</Notice> : null}

            <View style={styles.pad}>
              {RECEIPT_KEYS.map((row) => (
                <View key={row.join("")} style={styles.padRow}>
                  {row.map((key) => (
                    <Pressable
                      key={key}
                      testID={`receipt-key-${key}`}
                      onPress={() => press(key)}
                      onLongPress={key === "back" ? () => receipt.onAmount(() => "") : undefined}
                      disabled={receipt.busy || locked}
                      accessibilityRole="button"
                      accessibilityLabel={key === "back" ? "Delete" : key === "." ? "Point" : key}
                      accessibilityHint={key === "back" ? "Hold to clear" : undefined}
                      style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
                    >
                      {key === "back" ? (
                        <Icon name="backspace-outline" size={26} color={color.text} />
                      ) : (
                        <Text style={styles.keyText}>{key}</Text>
                      )}
                    </Pressable>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>

          {waiting ? (
            <SwipeButton
              tone="graphite"
              label={`Waiting for the customer to OK ${peso(pending)}`}
              onConfirm={() => undefined}
              disabled
            />
          ) : check === "needs_approval" && receipt.onAskApproval && totalCentavos != null ? (
            <SwipeButton
              tone="graphite"
              testID="receipt-ask"
              label={`Ask customer to approve ${peso(totalCentavos)}`}
              onConfirm={receipt.onAskApproval}
              loading={budget?.busy}
              loadingLabel="Asking…"
              disabled={locked}
            />
          ) : (
            <SwipeButton
              testID="receipt-confirm"
              label="Confirm & head to drop-off"
              onConfirm={receipt.onSubmit}
              loading={receipt.busy}
              loadingLabel="Saving receipt…"
              disabled={totalCentavos == null || locked}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const LINE: Record<Exclude<ReceiptCheck, "empty">, { icon: "checkmark-circle" | "alert-circle" | "hand-left"; tint: string; soft: string }> = {
  within: { icon: "checkmark-circle", tint: color.success, soft: color.successSoft },
  over: { icon: "alert-circle", tint: color.warning, soft: color.warningSoft },
  needs_approval: { icon: "hand-left", tint: color.danger, soft: color.dangerSoft },
};

/** One line under the amount: how it compares with the customer's budget. */
function BudgetLine({
  check,
  budgetCentavos,
  totalCentavos,
  limitCentavos,
}: {
  check: ReceiptCheck;
  budgetCentavos: number;
  totalCentavos: number | null;
  limitCentavos: number;
}) {
  if (budgetCentavos <= 0) return null;
  if (check === "empty" || totalCentavos == null) {
    return <Text style={styles.budgetMuted}>{`Budget ${peso(budgetCentavos)}`}</Text>;
  }
  const text =
    check === "within"
      ? `Within the ${peso(budgetCentavos)} budget`
      : check === "over"
        ? `${peso(totalCentavos - budgetCentavos)} over the ${peso(budgetCentavos)} budget. Still OK to submit.`
        : `Over the ${peso(limitCentavos)} you can spend. Ask the customer first.`;
  const tone = LINE[check];
  return (
    <View style={[styles.budget, { backgroundColor: tone.soft }]} accessibilityLiveRegion="polite">
      <Icon name={tone.icon} size={18} color={tone.tint} />
      <Text style={[styles.budgetText, { color: color.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(18, 20, 31, 0.5)",
  },
  sheet: {
    maxHeight: "100%",
    backgroundColor: color.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
    gap: space.md,
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.border,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    gap: space.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
  },
  title: {
    ...type.section,
    color: color.text,
  },
  hint: {
    ...type.caption,
    color: color.textMuted,
    marginTop: 2,
  },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.muted,
  },
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: color.muted,
  },
  thumbEmpty: {
    alignItems: "center",
    justifyContent: "center",
  },
  photoText: {
    ...type.body,
    flex: 1,
    color: color.text,
  },
  retake: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: space.sm,
  },
  retakeText: {
    ...type.label,
    fontFamily: font.bold,
    color: color.blue,
  },
  amount: {
    ...type.display,
    fontSize: 44,
    lineHeight: 52,
    textAlign: "center",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  budgetMuted: {
    ...type.body,
    textAlign: "center",
    color: color.textMuted,
  },
  budget: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
  },
  budgetText: {
    ...type.label,
    flexShrink: 1,
  },
  pad: {
    gap: space.sm,
  },
  padRow: {
    flexDirection: "row",
    gap: space.sm,
  },
  key: {
    flex: 1,
    height: 58,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.muted,
  },
  keyPressed: {
    backgroundColor: color.border,
  },
  keyText: {
    ...type.title,
    fontSize: 26,
    color: color.text,
  },
});
