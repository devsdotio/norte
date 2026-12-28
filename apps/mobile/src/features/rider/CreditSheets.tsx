import { creditEntryLabel } from "@norte/shared";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { KitButton, Notice, Sheet, StatusPill, SummaryRow, color, space, type } from "@/components/kit";
import { pesoFromCentavos } from "@/features/shared/money";
import type { CreditLedgerRow, TopupRequestRow } from "@/lib/rider-credit";

import {
  creditEntryExplained,
  creditEntryIcon,
  creditHistoryLine,
  creditShortDate,
  topupMethodLabel,
  topupStatusForRider,
  topupStatusIcon,
} from "./credit-catalog";

/** The key fact of the sheet: the amount, large, with its status beside it. */
function Amount({ value, children }: { value: string; children?: ReactNode }) {
  return (
    <View style={styles.amount}>
      <Text style={styles.amountText}>{value}</Text>
      {children}
    </View>
  );
}

type TopupSheetProps = {
  visible: boolean;
  /** Kept while the sheet slides out. */
  row: TopupRequestRow | null;
  /** The online checkout still works. */
  canContinue: boolean;
  /** Which action is running. */
  busy: "continue" | "cancel" | null;
  error: string | null;
  onContinue: () => void;
  onCancel: () => void;
  onClose: () => void;
};

/** One top-up: amount, status, how it was sent, Norte's note, and what an unpaid GCash payment still needs. */
export function TopupSheet({ visible, row, canContinue, busy, error, onContinue, onCancel, onClose }: TopupSheetProps) {
  if (!row) return null;
  const status = topupStatusForRider(row.status, row.method);
  const unpaid = row.method !== "gcash_manual" && row.status === "pending";
  return (
    <Sheet
      visible={visible}
      icon="wallet-outline"
      title="Top-up"
      hint={creditShortDate(row.createdAt)}
      onClose={onClose}
      actions={
        unpaid ? (
          <>
            {canContinue ? (
              <KitButton
                variant="accent"
                icon="open-outline"
                label="Continue to GCash"
                onPress={onContinue}
                loading={busy === "continue"}
                disabled={busy != null}
              />
            ) : null}
            <KitButton
              variant="outline"
              label="Cancel payment"
              onPress={onCancel}
              loading={busy === "cancel"}
              disabled={busy != null}
            />
          </>
        ) : undefined
      }
    >
      <Amount value={pesoFromCentavos(row.amountCentavos)}>
        <StatusPill label={status.label} tone={status.tone} icon={topupStatusIcon[row.status]} />
      </Amount>
      <View>
        <SummaryRow label="How" value={topupMethodLabel[row.method]} />
        {row.gcashReference ? <SummaryRow label="Reference" value={row.gcashReference} /> : null}
        {canContinue && row.expiresAt ? <SummaryRow label="Pay before" value={creditShortDate(row.expiresAt)} /> : null}
      </View>
      {row.reviewNote ? <Notice tone="info">{`Note from Norte: ${row.reviewNote}`}</Notice> : null}
      {error ? <Notice>{error}</Notice> : null}
    </Sheet>
  );
}

/** One change to the credit, in plain words. */
export function CreditEntrySheet({
  visible,
  row,
  onClose,
}: {
  visible: boolean;
  row: CreditLedgerRow | null;
  onClose: () => void;
}) {
  if (!row) return null;
  return (
    <Sheet
      visible={visible}
      icon={creditEntryIcon[row.entry]}
      title={creditEntryLabel[row.entry]}
      hint={creditShortDate(row.createdAt)}
      onClose={onClose}
    >
      <Amount value={creditHistoryLine(row).amount} />
      <Text style={styles.explained}>{creditEntryExplained[row.entry]}</Text>
      {row.reason ? <Notice tone="info">{row.reason}</Notice> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  amount: {
    gap: space.sm,
  },
  amountText: {
    ...type.display,
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  explained: {
    ...type.body,
    color: color.textMuted,
  },
});
